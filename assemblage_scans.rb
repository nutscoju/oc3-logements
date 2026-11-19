# encoding: UTF-8
# =============================================================================
# Assemblage scans 2.0 — rassembler plusieurs scans (.skp) en un seul modèle
#
# Installation :
#   1. Supprimer les anciennes versions du dossier Plugins
#      (aligner_3_points.rb, scan_assemblage.rb).
#   2. Copier ce fichier dans
#      %AppData%\SketchUp\SketchUp 20XX\SketchUp\Plugins
#   3. Redémarrer SketchUp, puis Extensions > Assemblage scans.
#
# Onglets : Importer · Relier · Ajuster · Contrôler · Envoyer (au site OC³ Logements).
# Tout déplacement passe par un aperçu : rien n'est appliqué avant « Valider ».
# =============================================================================

require 'sketchup.rb'
require 'json'
require 'fileutils'
require 'tmpdir'
require 'uri'

module CN
  module AssemblageScans

    VERSION = '2.3.0'.freeze
    SITE_OC3 = 'https://oc3-logements.pages.dev'.freeze # site OC³ Logements (modifiable dans l'onglet Envoyer)
    LIMITE_SCAN = 24 * 1024 * 1024                         # taille maximale d'un scan envoyé (stockage du site)
    PREFS   = 'CN_AssemblageScans'.freeze
    DICT    = 'CN_AssemblageScans'.freeze
    CM      = 1.0 / 2.54           # 1 cm en pouces (unité interne de SketchUp)
    MTR     = 100.0 / 2.54         # 1 m en pouces
    DEG     = Math::PI / 180.0
    PALETTE = %w[#6b7280 #1f6feb #c2570c #7c3aed #0f766e #b4237a #a16207 #2f855a].freeze
    LEVELS  = ['', 'R-2', 'R-1', 'RDC', 'R+1', 'R+2', 'R+3', 'R+4', 'R+5', 'R+6'].freeze
    METHOD_LABELS = {
      'auto' => 'Auto', 'points' => 'Points', 'surfaces' => 'Surfaces', 'stair' => 'Escalier'
    }.freeze
    QLABELS = { 'ok' => 'Bon calage', 'warn' => 'À vérifier', 'bad' => 'Mauvais calage' }.freeze

    def self.level_index(s)
      s = s.to_s
      return 0 if s == 'RDC'
      return Regexp.last_match(1).to_i if s =~ /\AR([+-]\d+)\z/
      nil
    end

    def self.level_name(i)
      return 'RDC' if i.zero?
      i > 0 ? "R+#{i}" : "R#{i}"
    end

    def self.fmt(x, d = 1)
      format("%.#{d}f", x).tr('.', ',')
    end

    def self.sgn(x, d = 1)
      (x >= 0 ? '+' : '−') + fmt(x.abs, d)
    end

    # -------------------------------------------------------------------------
    # Maths sur des tableaux [x, y, z] (indépendant de SketchUp)
    # Transformation rigide rt = [R (3x3), t] : p -> R p + t
    # -------------------------------------------------------------------------
    module Fit
      module_function

      def sub(a, b); [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; end
      def add(a, b); [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; end
      def scale(a, s); [a[0] * s, a[1] * s, a[2] * s]; end
      def dot(a, b); a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; end
      def cross(a, b); [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; end
      def norm(a); Math.sqrt(dot(a, a)); end

      def normalize(a)
        n = norm(a)
        n > 0 ? scale(a, 1.0 / n) : a
      end

      def identity
        [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]]
      end

      def mat_vec(r, v)
        r.map { |row| row[0] * v[0] + row[1] * v[1] + row[2] * v[2] }
      end

      def mat_mul(a, b)
        (0..2).map { |i| (0..2).map { |j| a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j] } }
      end

      def rot_z(theta)
        c = Math.cos(theta)
        s = Math.sin(theta)
        [[c, -s, 0.0], [s, c, 0.0], [0.0, 0.0, 1.0]]
      end

      def rodrigues(w)
        th = norm(w)
        return identity if th < 1e-12
        kx, ky, kz = scale(w, 1.0 / th)
        c = Math.cos(th)
        s = Math.sin(th)
        v = 1.0 - c
        [[c + kx * kx * v, kx * ky * v - kz * s, kx * kz * v + ky * s],
         [ky * kx * v + kz * s, c + ky * ky * v, ky * kz * v - kx * s],
         [kz * kx * v - ky * s, kz * ky * v + kx * s, c + kz * kz * v]]
      end

      def rt_identity; [identity, [0.0, 0.0, 0.0]]; end
      def rt_apply(rt, p); add(mat_vec(rt[0], p), rt[1]); end
      # a appliquée après b
      def rt_compose(a, b); [mat_mul(a[0], b[0]), add(mat_vec(a[0], b[1]), a[1])]; end
      # rotation r autour du point c
      def rt_about(r, c); [r, sub(c, mat_vec(r, c))]; end
      # angle de rotation autour de la verticale
      def yaw(r); Math.atan2(r[1][0], r[0][0]); end

      def centroid(pts)
        n = pts.size.to_f
        (0..2).map { |i| pts.inject(0.0) { |s, p| s + p[i] } / n }
      end

      def translation(r, cs, cd)
        sub(cd, mat_vec(r, cs))
      end

      # Rotation autour de la verticale + translation (moindres carrés).
      def fit_level(src, dst)
        cs = centroid(src)
        cd = centroid(dst)
        num = 0.0
        den = 0.0
        src.each_with_index do |s, i|
          d = dst[i]
          sx = s[0] - cs[0]
          sy = s[1] - cs[1]
          dx = d[0] - cd[0]
          dy = d[1] - cd[1]
          num += sx * dy - sy * dx
          den += sx * dx + sy * dy
        end
        theta = (num.abs < 1e-12 && den.abs < 1e-12) ? 0.0 : Math.atan2(num, den)
        r = rot_z(theta)
        [r, translation(r, cs, cd)]
      end

      # Rotation 3D libre + translation (méthode de Horn).
      def fit_3d(src, dst)
        cs = centroid(src)
        cd = centroid(dst)
        m = Array.new(3) { Array.new(3, 0.0) }
        src.each_with_index do |s, k|
          a = sub(s, cs)
          b = sub(dst[k], cd)
          3.times { |i| 3.times { |j| m[i][j] += a[i] * b[j] } }
        end
        sxx, sxy, sxz = m[0]
        syx, syy, syz = m[1]
        szx, szy, szz = m[2]
        n = [
          [sxx + syy + szz, syz - szy,        szx - sxz,        sxy - syx],
          [syz - szy,       sxx - syy - szz,  sxy + syx,        szx + sxz],
          [szx - sxz,       sxy + syx,       -sxx + syy - szz,  syz + szy],
          [sxy - syx,       szx + sxz,        syz + szy,       -sxx - syy + szz]
        ]
        vals, vecs = jacobi(n)
        k = (0..3).max_by { |i| vals[i] }
        q0, qx, qy, qz = (0..3).map { |i| vecs[i][k] }
        r = [
          [q0 * q0 + qx * qx - qy * qy - qz * qz, 2 * (qx * qy - q0 * qz), 2 * (qx * qz + q0 * qy)],
          [2 * (qy * qx + q0 * qz), q0 * q0 - qx * qx + qy * qy - qz * qz, 2 * (qy * qz - q0 * qx)],
          [2 * (qz * qx - q0 * qy), 2 * (qz * qy + q0 * qx), q0 * q0 - qx * qx - qy * qy + qz * qz]
        ]
        [r, translation(r, cs, cd)]
      end

      # Valeurs/vecteurs propres d'une matrice symétrique (Jacobi cyclique).
      def jacobi(a_in)
        n = a_in.size
        a = a_in.map(&:dup)
        v = Array.new(n) { |i| Array.new(n) { |j| i == j ? 1.0 : 0.0 } }
        100.times do
          off = 0.0
          (0...n).each { |i| ((i + 1)...n).each { |j| off += a[i][j]**2 } }
          break if off < 1e-24
          (0...n).each do |p|
            ((p + 1)...n).each do |q|
              next if a[p][q].abs < 1e-30
              theta = (a[q][q] - a[p][p]) / (2.0 * a[p][q])
              t = (theta >= 0 ? 1.0 : -1.0) / (theta.abs + Math.sqrt(theta * theta + 1.0))
              c = 1.0 / Math.sqrt(t * t + 1.0)
              s = t * c
              (0...n).each do |k|
                akp = a[k][p]
                akq = a[k][q]
                a[k][p] = c * akp - s * akq
                a[k][q] = s * akp + c * akq
              end
              (0...n).each do |k|
                apk = a[p][k]
                aqk = a[q][k]
                a[p][k] = c * apk - s * aqk
                a[q][k] = s * apk + c * aqk
              end
              (0...n).each do |k|
                vkp = v[k][p]
                vkq = v[k][q]
                v[k][p] = c * vkp - s * vkq
                v[k][q] = s * vkp + c * vkq
              end
            end
          end
        end
        [(0...n).map { |i| a[i][i] }, v]
      end

      # Résolution d'un système linéaire (pivot de Gauss partiel).
      def solve(a_in, b_in)
        n = b_in.size
        a = a_in.map(&:dup)
        b = b_in.dup
        n.times do |col|
          piv = (col...n).max_by { |r| a[r][col].abs }
          return nil if a[piv][col].abs < 1e-15
          a[col], a[piv] = a[piv], a[col]
          b[col], b[piv] = b[piv], b[col]
          ((col + 1)...n).each do |r|
            f = a[r][col] / a[col][col]
            next if f.zero?
            (col...n).each { |c| a[r][c] -= f * a[col][c] }
            b[r] -= f * b[col]
          end
        end
        x = Array.new(n, 0.0)
        (n - 1).downto(0) do |r|
          s = b[r]
          ((r + 1)...n).each { |c| s -= a[r][c] * x[c] }
          x[r] = s / a[r][r]
        end
        x
      end

      # Plan moyen d'un nuage : [centre, normale, écart quadratique]
      def plane_fit(pts)
        return nil if pts.size < 3
        c = centroid(pts)
        m = Array.new(3) { Array.new(3, 0.0) }
        pts.each do |p|
          d = sub(p, c)
          3.times { |i| 3.times { |j| m[i][j] += d[i] * d[j] } }
        end
        vals, vecs = jacobi(m)
        k = (0..2).min_by { |i| vals[i] }
        n = normalize([vecs[0][k], vecs[1][k], vecs[2][k]])
        [c, n, Math.sqrt([vals[k], 0.0].max / pts.size)]
      end

      def residuals(r, t, src, dst)
        src.each_with_index.map { |s, i| norm(sub(add(mat_vec(r, s), t), dst[i])) }
      end

      def non_collinear?(pts)
        return false if pts.size < 3
        p0 = pts[0]
        vecs = pts[1..-1].map { |p| sub(p, p0) }
        vecs.combination(2).any? do |a, b|
          la = norm(a)
          lb = norm(b)
          la > 0 && lb > 0 && norm(cross(a, b)) / (la * lb) > 0.05
        end
      end
    end

    # -------------------------------------------------------------------------
    # Grille de recherche du plus proche voisin
    # -------------------------------------------------------------------------
    class Grid
      OFF = 1 << 19

      def initialize(pts, cell)
        @pts = pts
        @cell = cell.to_f
        @h = {}
        pts.each_with_index do |p, i|
          k = ((((p[0] / @cell).floor + OFF) << 40) | (((p[1] / @cell).floor + OFF) << 20) |
               ((p[2] / @cell).floor + OFF))
          (@h[k] ||= []) << i
        end
      end

      def nearest(p, maxd)
        x = p[0]
        y = p[1]
        z = p[2]
        cx = (x / @cell).floor + OFF
        cy = (y / @cell).floor + OFF
        cz = (z / @cell).floor + OFF
        best = nil
        bd = maxd * maxd
        (cx - 1).upto(cx + 1) do |ix|
          (cy - 1).upto(cy + 1) do |iy|
            base = (ix << 40) | (iy << 20)
            (cz - 1).upto(cz + 1) do |iz|
              lst = @h[base | iz]
              next unless lst
              lst.each do |i|
                q = @pts[i]
                dx = q[0] - x
                dy = q[1] - y
                dz = q[2] - z
                d = dx * dx + dy * dy + dz * dz
                if d < bd
                  bd = d
                  best = i
                end
              end
            end
          end
        end
        best
      end
    end

    # -------------------------------------------------------------------------
    # Recalage automatique (ICP point-plan, niveau verrouillé ou libre)
    # -------------------------------------------------------------------------
    module ICP
      module_function

      def crop(pts, nrm, center, radius, max, seed)
        r2 = radius * radius
        idx = []
        pts.each_with_index do |p, i|
          dx = p[0] - center[0]
          dy = p[1] - center[1]
          dz = p[2] - center[2]
          idx << i if dx * dx + dy * dy + dz * dz <= r2
        end
        idx = idx.shuffle(random: Random.new(seed)).first(max) if idx.size > max
        [idx.map { |i| pts[i] }, idx.map { |i| nrm[i] }]
      end

      def subsample(pts, nrm, max, seed)
        return [pts, nrm] if pts.size <= max
        idx = (0...pts.size).to_a.shuffle(random: Random.new(seed)).first(max)
        [idx.map { |i| pts[i] }, idx.map { |i| nrm[i] }]
      end

      def compatible?(a, b)
        (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]).abs >= 0.5
      end

      # Une itération de Gauss-Newton point-plan.
      def step(ps, ns, grid, tp, tn, thr, level)
        c = Fit.centroid(ps)
        rs = Math.sqrt(ps.inject(0.0) { |s, p| s + (p[0] - c[0])**2 + (p[1] - c[1])**2 + (p[2] - c[2])**2 } / ps.size)
        rs = 1.0 if rs < 1e-6
        k = level ? 4 : 6
        ata = Array.new(k) { Array.new(k, 0.0) }
        atb = Array.new(k, 0.0)
        m = 0
        ps.each_with_index do |p, i|
          j = grid.nearest(p, thr)
          next unless j
          n = tn[j]
          next unless compatible?(ns[i], n)
          q = tp[j]
          r = n[0] * (p[0] - q[0]) + n[1] * (p[1] - q[1]) + n[2] * (p[2] - q[2])
          ax = (p[0] - c[0]) / rs
          ay = (p[1] - c[1]) / rs
          az = (p[2] - c[2]) / rs
          row = if level
                  [n[1] * ax - n[0] * ay, n[0], n[1], n[2]]
                else
                  [ay * n[2] - az * n[1], az * n[0] - ax * n[2], ax * n[1] - ay * n[0], n[0], n[1], n[2]]
                end
          k.times do |u|
            ru = row[u]
            atb[u] -= ru * r
            au = ata[u]
            k.times { |v| au[v] += ru * row[v] }
          end
          m += 1
        end
        return nil if m < k + 3
        tr = 0.0
        k.times { |u| tr += ata[u][u] }
        lam = 1e-3 * tr / k + 1e-12
        k.times { |u| ata[u][u] += lam }
        x = Fit.solve(ata, atb)
        return nil unless x
        if level
          ang = x[0] / rs
          r = Fit.rot_z(ang)
          t = [x[1], x[2], x[3]]
        else
          w = [x[0] / rs, x[1] / rs, x[2] / rs]
          ang = Fit.norm(w)
          r = Fit.rodrigues(w)
          t = [x[3], x[4], x[5]]
        end
        [[r, Fit.add(Fit.sub(c, Fit.mat_vec(r, c)), t)], Fit.norm(t), ang.abs]
      end

      def run(sp, sn, grids, tp, tn, schedule, level)
        rt = Fit.rt_identity
        cp = sp
        cn = sn
        schedule.each do |thr, iters|
          grid = (grids[thr] ||= Grid.new(tp, thr))
          iters.times do
            res = step(cp, cn, grid, tp, tn, thr, level)
            break unless res
            d_rt, dt, da = res
            cp = cp.map { |p| Fit.rt_apply(d_rt, p) }
            cn = cn.map { |n| Fit.mat_vec(d_rt[0], n) }
            rt = Fit.rt_compose(d_rt, rt)
            break if dt < 0.004 && da < 2e-5
          end
        end
        [rt, cp, cn]
      end

      def evaluate(ps, ns, grid, tp, tn, thr)
        inl = 0
        ss = 0.0
        ps.each_with_index do |p, i|
          j = grid.nearest(p, thr)
          next unless j
          n = tn[j]
          next unless compatible?(ns[i], n)
          q = tp[j]
          r = n[0] * (p[0] - q[0]) + n[1] * (p[1] - q[1]) + n[2] * (p[2] - q[2])
          inl += 1
          ss += r * r
        end
        [ps.empty? ? 0.0 : inl.to_f / ps.size, inl > 0 ? Math.sqrt(ss / inl) : nil]
      end

      # fixed / moving : [points, normales] en coordonnées monde.
      # seed_f / seed_m : le même point cliqué sur chaque bloc.
      def auto(fixed, moving, seed_f, seed_m, radius, level, full_search)
        tp, tn = crop(fixed[0], fixed[1], seed_f, radius, 6000, 1)
        sp, sn = crop(moving[0], moving[1], seed_m, radius, 2500, 2)
        return nil if tp.size < 60 || sp.size < 60
        cpts, cnrm = subsample(sp, sn, 300, 3)
        ctp, ctn = subsample(tp, tn, 2500, 4)
        cgrids = {}
        sched_c = [[50 * CM, 3], [25 * CM, 3], [12 * CM, 4]]
        eval_c = Grid.new(ctp, 6 * CM)
        angles = full_search ? (0...24).map { |i| i * 15.0 } : [-20.0, -10.0, 0.0, 10.0, 20.0]
        best = nil
        angles.each do |deg|
          r0 = Fit.rot_z(deg * DEG)
          rt0 = [r0, Fit.sub(seed_f, Fit.mat_vec(r0, seed_m))]
          p0 = cpts.map { |p| Fit.rt_apply(rt0, p) }
          n0 = cnrm.map { |n| Fit.mat_vec(r0, n) }
          rt, cp, cn = run(p0, n0, cgrids, ctp, ctn, sched_c, true)
          inl, = evaluate(cp, cn, eval_c, ctp, ctn, 6 * CM)
          best = [inl, Fit.rt_compose(rt, rt0)] if best.nil? || inl > best[0]
        end
        rt_b = best[1]
        p1 = sp.map { |p| Fit.rt_apply(rt_b, p) }
        n1 = sn.map { |n| Fit.mat_vec(rt_b[0], n) }
        rt, cp, cn = run(p1, n1, {}, tp, tn, [[15 * CM, 8], [8 * CM, 8], [4 * CM, 8], [2 * CM, 10]], level)
        inl, rms = evaluate(cp, cn, Grid.new(tp, 3 * CM), tp, tn, 3 * CM)
        { rt: Fit.rt_compose(rt, rt_b), inliers: inl, rms: rms, n_src: sp.size, n_tgt: tp.size }
      end
    end

    # -------------------------------------------------------------------------
    # Calage par surfaces (mur sur mur, sol sur sol, dalle…)
    # pairs : [{ pm:, nm:, pf:, nf:, thick:, flip: }] en coordonnées monde
    # -------------------------------------------------------------------------
    module Solver
      module_function

      def surfaces(pairs, pivot)
        sx = 0.0
        sy = 0.0
        pairs.each do |pr|
          nm = pr[:nm]
          nf = pr[:nf]
          next if nm[2].abs > 0.5 || nf[2].abs > 0.5
          d = Math.atan2(nf[1], nf[0]) - Math.atan2(nm[1], nm[0])
          sx += Math.cos(2 * d)
          sy += Math.sin(2 * d)
        end
        theta = (sx.abs > 1e-12 || sy.abs > 1e-12) ? Math.atan2(sy, sx) / 2.0 : 0.0
        rt_rot = Fit.rt_about(Fit.rot_z(theta), pivot)
        a = Array.new(3) { Array.new(3, 0.0) }
        b = [0.0, 0.0, 0.0]
        targets = []
        pairs.each do |pr|
          pm = Fit.rt_apply(rt_rot, pr[:pm])
          nf = Fit.normalize(pr[:nf])
          cur = Fit.dot(nf, Fit.sub(pm, pr[:pf]))
          s = if pr[:thick].to_f <= 0
                0.0
              else
                (cur >= 0 ? 1.0 : -1.0) * (pr[:flip] ? -1.0 : 1.0) * pr[:thick]
              end
          targets << s
          bk = s - cur
          3.times do |u|
            b[u] += nf[u] * bk
            3.times { |v| a[u][v] += nf[u] * nf[v] }
          end
        end
        3.times { |u| a[u][u] += 1e-6 }
        t = Fit.solve(a, b) || [0.0, 0.0, 0.0]
        rt = [rt_rot[0], Fit.add(rt_rot[1], t)]
        res = pairs.each_with_index.map do |pr, i|
          Fit.dot(Fit.normalize(pr[:nf]), Fit.sub(Fit.rt_apply(rt, pr[:pm]), pr[:pf])) - targets[i]
        end
        { rt: rt, rms: Math.sqrt(res.inject(0.0) { |s, e| s + e * e } / res.size), theta: theta }
      end
    end

    # -------------------------------------------------------------------------
    # Conversions SketchUp <-> tableaux
    # -------------------------------------------------------------------------
    module Geo
      module_function

      def pt(p)
        [p.x.to_f, p.y.to_f, p.z.to_f]
      end

      def rt_from(tr)
        a = tr.to_a
        [[[a[0], a[4], a[8]], [a[1], a[5], a[9]], [a[2], a[6], a[10]]], [a[12], a[13], a[14]]]
      end

      def to_tr(rt)
        r, t = rt
        Geom::Transformation.new([r[0][0], r[1][0], r[2][0], 0.0,
                                  r[0][1], r[1][1], r[2][1], 0.0,
                                  r[0][2], r[1][2], r[2][2], 0.0,
                                  t[0], t[1], t[2], 1.0])
      end

      def color(hex)
        h = hex.to_s.delete('#')
        Sketchup::Color.new(h[0, 2].to_i(16), h[2, 2].to_i(16), h[4, 2].to_i(16))
      end
    end

    # -------------------------------------------------------------------------
    # Échantillons de surface (points + normales) par définition, en cache
    # -------------------------------------------------------------------------
    module Sampler
      MAX = 60_000
      @cache = {}

      class << self
        def clear
          @cache = {}
        end

        def local(defn)
          @cache[defn.entityID] ||= build(defn)
        end

        def world(inst)
          s = local(inst.definition)
          rt = Geo.rt_from(inst.transformation)
          r = rt[0]
          [s[:pts].map { |p| Fit.rt_apply(rt, p) }, s[:nrm].map { |n| Fit.normalize(Fit.mat_vec(r, n)) }]
        end

        private

        def build(defn)
          rng = Random.new(42)
          res = []
          count = 0
          walk(defn.entities, Geom::Transformation.new, 0) do |face, tr|
            count += 1
            if res.size < MAX
              res << [face, tr]
            else
              j = rng.rand(count)
              res[j] = [face, tr] if j < MAX
            end
          end
          pts = []
          nrm = []
          res.each do |face, tr|
            vs = face.vertices
            next if vs.empty?
            sx = 0.0
            sy = 0.0
            sz = 0.0
            vs.each do |v|
              q = v.position
              sx += q.x
              sy += q.y
              sz += q.z
            end
            k = vs.size.to_f
            c = Geom::Point3d.new(sx / k, sy / k, sz / k).transform(tr)
            n = face.normal.transform(tr)
            next unless n.valid?
            n.normalize!
            pts << [c.x.to_f, c.y.to_f, c.z.to_f]
            nrm << [n.x.to_f, n.y.to_f, n.z.to_f]
          end
          { pts: pts, nrm: nrm, faces: count }
        end

        def walk(ents, tr, depth, &blk)
          ents.each do |e|
            if e.is_a?(Sketchup::Face)
              yield e, tr
            elsif (e.is_a?(Sketchup::Group) || e.is_a?(Sketchup::ComponentInstance)) && depth < 16
              walk(e.definition.entities, tr * e.transformation, depth + 1, &blk)
            end
          end
        end
      end
    end

    # -------------------------------------------------------------------------
    # Analyses : sol/plafond, redressement, plan sous un clic
    # -------------------------------------------------------------------------
    module Analysis
      module_function

      def floor_ceiling(inst)
        pts, nrm = Sampler.world(inst)
        zs = []
        pts.each_with_index { |p, i| zs << p[2] if nrm[i][2].abs > 0.966 }
        return nil if zs.size < 80
        bin = 2.0 * CM
        zmin = zs.min
        hist = Hash.new(0)
        zs.each { |z| hist[((z - zmin) / bin).floor] += 1 }
        smooth = {}
        hist.each_key { |k| smooth[k] = hist[k - 1] + hist[k] + hist[k + 1] }
        ranked = smooth.sort_by { |k, v| [-v, k] }
        b1, v1 = ranked.first
        gap = (1.8 * MTR / bin).ceil
        b2 = ranked.find { |k, v| (k - b1).abs >= gap && v >= v1 * 0.15 }
        return nil unless b2
        lo, hi = [b1, b2[0]].minmax
        [refine(zs, zmin + (lo + 0.5) * bin), refine(zs, zmin + (hi + 0.5) * bin)]
      end

      def refine(zs, z0)
        sel = zs.select { |z| (z - z0).abs <= 3 * CM }
        sel.empty? ? z0 : sel.inject(:+) / sel.size
      end

      # Rotation qui remet le sol à l'horizontale (nil si déjà de niveau).
      def tilt_correction(inst)
        _pts, nrm = Sampler.world(inst)
        cmin = Math.cos(12 * DEG)
        sx = 0.0
        sy = 0.0
        sz = 0.0
        cnt = 0
        nrm.each do |n|
          next if n[2].abs < cmin
          s = n[2] >= 0 ? 1.0 : -1.0
          sx += s * n[0]
          sy += s * n[1]
          sz += s * n[2]
          cnt += 1
        end
        return nil if cnt < 200
        avg = Fit.normalize([sx, sy, sz])
        tilt = Math.acos([[avg[2], 1.0].min, -1.0].max)
        return nil if tilt < 0.03 * DEG
        axis = Fit.normalize(Fit.cross(avg, [0.0, 0.0, 1.0]))
        [Geom::Transformation.rotation(inst.bounds.center, Geom::Vector3d.new(*axis), tilt), tilt / DEG]
      end

      # Plan moyen autour d'un clic : [point, normale] en coordonnées monde.
      def plane_from_pick(pick, radius = 20 * CM)
        face = pick[:face]
        return nil unless face && face.valid?
        tr = pick[:tr] || Geom::Transformation.new
        c = pick[:pt]
        cl = Geom::Point3d.new(*c).transform(tr.inverse)
        seen = { face => true }
        queue = [face]
        pts = []
        until queue.empty? || seen.size > 800
          f = queue.shift
          f.vertices.each { |v| pts << v.position }
          f.edges.each do |e|
            e.faces.each do |g|
              next if seen[g]
              next if g.bounds.center.distance(cl) > radius
              seen[g] = true
              queue << g
            end
          end
        end
        fit = Fit.plane_fit(pts.map { |p| Geo.pt(p.transform(tr)) })
        if fit && seen.size >= 4 && fit[2] < 2.5 * CM
          n = fit[1]
          d = Fit.dot(n, Fit.sub(c, fit[0]))
          return [Fit.sub(c, Fit.scale(n, d)), n]
        end
        n = face.normal.transform(tr)
        n.valid? ? [c, Fit.normalize(Geo.pt(n))] : nil
      end
    end

    # -------------------------------------------------------------------------
    # Blocs (un scan = un groupe ou composant de premier niveau)
    # -------------------------------------------------------------------------
    module Blocks
      module_function

      def all(model = Sketchup.active_model)
        model.entities.select do |e|
          (e.is_a?(Sketchup::Group) || e.is_a?(Sketchup::ComponentInstance)) && e.get_attribute(DICT, 'id')
        end
      end

      def id(b); b.get_attribute(DICT, 'id'); end

      def find(bid, model = Sketchup.active_model)
        return nil if bid.nil? || bid.to_s.empty?
        all(model).find { |e| id(e) == bid }
      end

      def name(b)
        n = b.get_attribute(DICT, 'name').to_s
        n = b.name.to_s if n.empty?
        n = b.definition.name.to_s if n.empty?
        n
      end

      def ref?(b); b.get_attribute(DICT, 'ref') == true; end

      def reference(model = Sketchup.active_model)
        all(model).find { |b| ref?(b) }
      end

      def set_reference(model, inst)
        all(model).each { |b| b.set_attribute(DICT, 'ref', b == inst) }
      end

      def new_id
        "b#{Time.now.to_i.to_s(36)}#{rand(36**6).to_s(36)}"
      end

      def register(inst, bname, level)
        used = all(inst.model).map { |e| e.get_attribute(DICT, 'color').to_i }
        color = (0...PALETTE.size).find { |i| !used.include?(i) } || used.size % PALETTE.size
        inst.set_attribute(DICT, 'id', new_id)
        inst.set_attribute(DICT, 'name', bname)
        inst.set_attribute(DICT, 'level', level.to_s)
        inst.set_attribute(DICT, 'color', color)
        inst.set_attribute(DICT, 'import_tr', inst.transformation.to_a)
        inst.name = bname if inst.name.to_s.empty?
      end

      def fix_duplicates(model)
        seen = {}
        all(model).each do |b|
          if seen[id(b)]
            b.set_attribute(DICT, 'id', new_id)
            b.set_attribute(DICT, 'ref', false)
          end
          seen[id(b)] = true
        end
      end

      def sorted(model = Sketchup.active_model)
        all(model).sort_by do |b|
          li = AssemblageScans.level_index(b.get_attribute(DICT, 'level'))
          [li.nil? ? 1 : 0, li || 0, name(b).downcase]
        end
      end

      def info(b)
        lvl = b.get_attribute(DICT, 'level').to_s
        { id: id(b), name: name(b), level: lvl, li: AssemblageScans.level_index(lvl),
          color: PALETTE[b.get_attribute(DICT, 'color').to_i % PALETTE.size],
          ref: ref?(b), locked: b.locked?, hidden: b.hidden? }
      end
    end

    # -------------------------------------------------------------------------
    # Aperçu : le bloc bouge sans rien enregistrer tant qu'on ne valide pas
    # -------------------------------------------------------------------------
    class Session
      attr_reader :inst, :orig, :base, :current, :source, :link, :showing

      def initialize(inst, base, source, link = nil)
        @inst = inst
        @orig = inst.transformation
        @base = base
        @current = base
        @stack = []
        @source = source
        @link = link
        @showing = :after
        show
      end

      def valid?; @inst.valid?; end
      def undo?; !@stack.empty?; end

      def push(tr)
        @stack << @current
        @current = tr
        @showing = :after
        show
      end

      def undo
        return unless undo?
        @current = @stack.pop
        @showing = :after
        show
      end

      def revert
        @stack << @current
        @current = @base
        @showing = :after
        show
      end

      def compare(which)
        @showing = which == :before ? :before : :after
        show
      end

      def show
        @inst.move!(@showing == :before ? @orig : @current) if @inst.valid?
      end

      def cancel
        @inst.move!(@orig) if @inst.valid?
      end

      def commit(op_name)
        return false unless @inst.valid?
        @inst.move!(@orig)
        model = @inst.model
        model.start_operation(op_name, true)
        @inst.transformation = @current
        yield if block_given?
        model.commit_operation
        true
      end
    end

    # -------------------------------------------------------------------------
    # Outil de clic dans le modèle (points, surfaces, pivot…)
    # steps : [{ id:, name:, color:, prompt: }] répétés par cycle
    # -------------------------------------------------------------------------
    class PickTool
      def initialize(steps, repeat, prompt_cb, done_cb)
        @steps = steps
        @repeat = repeat
        @prompt_cb = prompt_cb
        @done_cb = done_cb
        @ip = Sketchup::InputPoint.new
        @picks = []
        @closed = false
      end

      def activate
        update
      end

      def resume(view)
        update
        view.invalidate
      end

      def deactivate(view)
        view.invalidate
        close(nil)
      end

      def onMouseMove(flags, x, y, view)
        @ip.pick(view, x, y)
        view.tooltip = @ip.tooltip if @ip.valid?
        view.invalidate
      end

      def onLButtonDown(flags, x, y, view)
        @ip.pick(view, x, y)
        return unless @ip.valid?
        step = @steps[@picks.size % @steps.size]
        if step[:id]
          top = top_block(view, x, y)
          unless top && Blocks.id(top) == step[:id]
            UI.beep
            Sketchup.set_status_text("Clique sur le bloc « #{step[:name]} ».", SB_PROMPT)
            return
          end
        end
        @picks << { pt: Geo.pt(@ip.position), face: @ip.face, tr: @ip.transformation }
        if !@repeat && @picks.size >= @steps.size
          finish
        else
          update
        end
        view.invalidate
      end

      def onReturn(view)
        finish if cycles >= 1
      end

      def onKeyDown(key, repeat, flags, view)
        return false unless key == 8 # Retour arrière
        @picks.pop
        update
        view.invalidate
        true
      end

      def onCancel(reason, view)
        Sketchup.active_model.select_tool(nil)
      end

      def getExtents
        bb = Geom::BoundingBox.new
        @picks.each { |p| bb.add(Geom::Point3d.new(*p[:pt])) }
        bb
      end

      def draw(view)
        @ip.draw(view) if @ip.valid? && @ip.display?
        n = @steps.size
        view.line_width = 2
        orange = Sketchup::Color.new(255, 140, 0)
        @picks.each_slice(n) do |grp|
          next if grp.size < 2
          view.drawing_color = orange
          view.line_stipple = '.'
          view.draw(GL_LINE_STRIP, grp.map { |p| Geom::Point3d.new(*p[:pt]) })
        end
        if @picks.size % n != 0 && @ip.valid?
          view.drawing_color = orange
          view.line_stipple = '-'
          view.draw(GL_LINES, [Geom::Point3d.new(*@picks.last[:pt]), @ip.position])
        end
        view.line_stipple = ''
        @picks.each_with_index do |p, i|
          view.draw_points([Geom::Point3d.new(*p[:pt])], 11, 2, Geo.color(@steps[i % n][:color] || '#ff0000'))
        end
      end

      def cycles
        @picks.size / @steps.size
      end

      def finish
        result = @picks.first(cycles * @steps.size)
        close(result)
        Sketchup.active_model.select_tool(nil)
      end

      private

      def close(result)
        return if @closed
        @closed = true
        Sketchup.set_status_text('', SB_PROMPT)
        @done_cb.call(result)
      end

      def update
        step = @steps[@picks.size % @steps.size]
        text = step[:prompt].dup
        text << "  ·  Entrée pour calculer (#{cycles} paire#{cycles > 1 ? 's' : ''})" if @repeat && cycles >= 1
        Sketchup.set_status_text("#{text}  ·  Retour arrière : annuler le point  ·  Échap : arrêter", SB_PROMPT)
        @prompt_cb.call(step[:prompt], cycles) if @prompt_cb
      end

      def top_block(view, x, y)
        ph = view.pick_helper
        ph.do_pick(x, y)
        ph.count.times do |i|
          path = ph.path_at(i)
          next unless path && !path.empty?
          top = path.first
          return top if top.respond_to?(:get_attribute) && Blocks.id(top)
        end
        nil
      end
    end

    # -------------------------------------------------------------------------
    # Coupes de contrôle (plan / verticale)
    # -------------------------------------------------------------------------
    module Sections
      module_function

      def current(model)
        model.entities.grep(Sketchup::SectionPlane).find { |s| s.get_attribute(DICT, 'cut') }
      end

      def kind(model)
        sp = current(model)
        sp ? sp.get_attribute(DICT, 'cut') : nil
      end

      def bounds_of(insts)
        bb = Geom::BoundingBox.new
        insts.each { |i| bb.add(i.bounds) }
        bb
      end

      def plan(insts, z)
        model = Sketchup.active_model
        bb = bounds_of(insts)
        c = bb.center
        target = Geom::Point3d.new(c.x, c.y, z)
        make(model, [target, Geom::Vector3d.new(0, 0, -1)], 'plan')
        save_camera(model.active_view)
        eye = Geom::Point3d.new(c.x, c.y, z + [bb.diagonal, 10 * MTR].max)
        set_camera(model.active_view, eye, target, Geom::Vector3d.new(0, 1, 0), insts)
      end

      def vertical(insts, pt)
        model = Sketchup.active_model
        view = model.active_view
        d = view.camera.direction
        dir = Geom::Vector3d.new(d.x, d.y, 0)
        dir = Geom::Vector3d.new(0, 1, 0) unless dir.length > 1e-6
        dir.normalize!
        make(model, [pt, dir], 'vertical')
        save_camera(view)
        dist = [bounds_of(insts).diagonal, 10 * MTR].max
        eye = pt.offset(dir.reverse, dist)
        set_camera(view, eye, pt, Geom::Vector3d.new(0, 0, 1), insts)
      end

      def make(model, plane, kind)
        model.start_operation('Coupe de contrôle', true)
        old = current(model)
        old.erase! if old
        sp = model.entities.add_section_plane(plane)
        sp.set_attribute(DICT, 'cut', kind)
        sp.name = 'Assemblage – coupe' if sp.respond_to?(:name=)
        sp.activate
        ro = model.rendering_options
        @planes_was = ro['DisplaySectionPlanes'] if @planes_was.nil?
        ro['DisplaySectionCuts'] = true
        ro['DisplaySectionPlanes'] = false
        model.commit_operation
      end

      def flip
        model = Sketchup.active_model
        sp = current(model)
        return unless sp
        a, b, c, d = sp.get_plane
        model.start_operation('Inverser la coupe', true)
        sp.set_plane([-a, -b, -c, -d])
        model.commit_operation
      end

      def clear
        model = Sketchup.active_model
        sp = current(model)
        if sp
          model.start_operation('Retirer la coupe', true)
          sp.erase!
          model.rendering_options['DisplaySectionPlanes'] = @planes_was unless @planes_was.nil?
          @planes_was = nil
          model.commit_operation
        end
        restore_camera(model.active_view)
      end

      def save_camera(view)
        return if @cam
        c = view.camera
        @cam = [c.eye, c.target, c.up, c.perspective?, c.perspective? ? c.fov : c.height]
      end

      def restore_camera(view)
        return unless @cam
        eye, target, up, persp, val = @cam
        cam = Sketchup::Camera.new(eye, target, up)
        cam.perspective = persp
        if persp
          cam.fov = val
        else
          cam.height = val
        end
        view.camera = cam
        @cam = nil
      end

      def set_camera(view, eye, target, up, insts)
        cam = Sketchup::Camera.new(eye, target, up)
        cam.perspective = false
        view.camera = cam
        view.zoom(insts) unless insts.empty?
      end
    end

    # -------------------------------------------------------------------------
    # Panneau (HtmlDialog) et logique des 4 onglets
    # -------------------------------------------------------------------------
    module Panel
      HOWTO = <<~TXT.freeze
        ASSEMBLAGE SCANS — mode d'emploi

        1. IMPORTER : choisis le dossier des scans (.skp), donne un niveau à chaque fichier, puis Importer.
           Chaque scan devient un « bloc ». Le bloc de référence (étoile) ne bouge pas.

        2. RELIER : choisis le bloc fixe et le bloc à placer, puis une méthode :
           • Automatique : clique le même point sur les deux blocs, le calcul fait le reste.
           • Par points : des paires de points (2 à 4, bien écartées), puis Entrée.
           • Par surfaces : mur sur mur, sol sur sol… avec un écart (épaisseur) si besoin.
           • Par escalier : clique la même marche sur les deux blocs.
           Un aperçu s'affiche : compare Avant / Après, puis Valider ou Réajuster.

        3. AJUSTER : rotations XY / YZ / XZ, déplacements au millimètre, placement à des coordonnées.
           Tout reste en aperçu jusqu'à « Valider la position ».

        4. CONTRÔLER : liaisons, épaisseurs de dalle, hauteurs sous plafond, rapport,
           et regroupement final en un seul modèle.

        5. ENVOYER : colle une fois ta clé d'accès du site OC³ Logements (Mon compte → Clés d'accès),
           choisis un bâtiment existant ou « Nouveau bâtiment » (maison…), exporte le modèle en GLB
           (ou choisis un GLB), coche « Joindre le fichier SketchUp » si besoin, puis Envoyer au site :
           le formulaire s'ouvre dans le navigateur, avec le scan, les niveaux et le .skp en document.

        Astuce : si deux blocs se superposent, masque-en un avec l'œil (onglet Importer) pour cliquer l'autre.
      TXT

      class << self
        # ---------------------------------------------------------------- ouverture
        def show
          if @dlg && @dlg.visible?
            @dlg.bring_to_front
            return
          end
          init_state
          @dlg = UI::HtmlDialog.new(
            dialog_title: 'OC³ Logements · Assemblage scans',
            preferences_key: 'CN_AssemblageScans_Panel',
            scrollable: false,
            resizable: true,
            width: 420,
            height: 820,
            min_width: 380,
            min_height: 560,
            style: UI::HtmlDialog::STYLE_DIALOG
          )
          @dlg.set_html(HTML)
          @dlg.add_action_callback('cmd') do |_ctx, name, payload|
            safe { handle(name.to_s, parse(payload)) }
          end
          @dlg.set_on_closed { safe { cleanup } }
          @dlg.show
        end

        private

        def init_state
          return if @init
          @init = true
          @tab = 'import'
          @dir = recent.first
          @dir = nil if @dir && !File.directory?(@dir)
          @recursive = false
          @files = []
          @file_levels = {}
          @placement = 'origin'
          @opts = { 'straighten' => true, 'tags' => true, 'lock' => true }
          @rel = { fixed: nil, moving: nil, method: 'auto', level: true, radius: 3.0, orient: 'unknown',
                   thick: 0.0, flip: false, phase: 'idle', prompt: '', pairs: 0, result: nil, picks: nil }
          @adj = { block: nil, plane: 'xy', step_rot: 1.0, pivot: 'center', pivot_pt: nil, mode: 'rel',
                   step_move: 1.0, ref_local: nil, ref_seq: 0, picking: nil }
          @session = nil
          @tool = nil
          @checks = nil
          @status = ''
          env_init
          scan
        end

        def parse(payload)
          s = payload.to_s
          s.empty? ? {} : JSON.parse(s)
        rescue JSON::ParserError
          {}
        end

        def safe
          yield
        rescue StandardError => e
          @status = "Erreur : #{e.message}"
          puts "[Assemblage scans] #{e.class} : #{e.message}"
          puts e.backtrace.first(12).join("\n") if e.backtrace
          begin
            push_state
          rescue StandardError
            nil
          end
        end

        def cleanup
          stop_tool
          cancel_session
          @dlg = nil
        end

        # ---------------------------------------------------------------- aiguillage
        def handle(name, d)
          @status = '' unless %w[ready tab compare].include?(name)
          case name
          when 'ready' then nil
          when 'tab' then switch_tab(d['tab'].to_s)
          when 'help' then UI.messagebox(HOWTO, MB_MULTILINE, 'Assemblage scans')
          # Importer
          when 'pick_folder' then pick_folder
          when 'open_folder' then open_folder(d['v'])
          when 'recursive'
            @recursive = d['on'] ? true : false
            scan
          when 'file_level' then @file_levels[d['rel'].to_s] = d['v'].to_s
          when 'placement' then @placement = d['v'] == 'grid' ? 'grid' : 'origin'
          when 'opt' then @opts[d['k'].to_s] = d['on'] ? true : false
          when 'import' then do_import(Array(d['files']))
          # Blocs
          when 'block_level' then block_level(d['id'], d['v'])
          when 'block_ref' then block_ref(d['id'])
          when 'block_hide' then block_toggle(d['id'], :hidden)
          when 'block_lock' then block_toggle(d['id'], :locked)
          when 'block_remove' then block_remove(d['id'])
          when 'block_select' then block_select(d['id'])
          when 'add_selection' then add_selection
          # Relier
          when 'rel_set' then rel_set(d['k'].to_s, d.key?('on') ? d['on'] : d['v'])
          when 'rel_swap' then rel_swap
          when 'rel_start' then rel_start
          when 'rel_compute' then @tool.finish if @tool && @tool.cycles >= 1
          when 'rel_cancel' then rel_cancel
          when 'rel_flip' then rel_flip
          when 'rel_validate' then rel_validate
          when 'reajuster' then reajuster
          when 'compare' then @session.compare(d['v'] == 'before' ? :before : :after) if @session
          # Ajuster
          when 'adj_set' then adj_set(d['k'].to_s, d['v'])
          when 'adj_from_selection' then adj_from_selection(true)
          when 'adj_rotate' then adj_rotate(num(d['angle']))
          when 'adj_move' then adj_move(num(d['x']), num(d['y']), num(d['z']))
          when 'adj_place' then adj_place(num(d['x']), num(d['y']), num(d['z']))
          when 'adj_nudge' then adj_nudge(d['axis'].to_s, num(d['sign']))
          when 'adj_nudge_rot' then adj_rotate(num(d['sign']) * @adj[:step_rot])
          when 'adj_pick_pivot' then adj_pick(:pivot)
          when 'adj_pick_ref' then adj_pick(:ref)
          when 'adj_undo' then @session.undo if @session
          when 'adj_revert' then @session.revert if @session
          when 'adj_import' then adj_import
          when 'adj_validate' then adj_validate
          when 'adj_cancel' then adj_cancel
          # Vues
          when 'cut_plan' then cut_plan
          when 'cut_vertical' then cut_vertical
          when 'cut_flip' then Sections.flip
          when 'cut_clear' then Sections.clear
          when 'xray'
            ro = Sketchup.active_model.rendering_options
            ro['ModelTransparency'] = !ro['ModelTransparency']
          # Contrôler
          when 'ctl_refresh'
            Sampler.clear
            compute_checks
          when 'report' then report
          when 'merge' then merge
          # Envoyer
          when 'env_set' then env_set(d['k'].to_s, d.key?('on') ? d['on'] : d['v'].to_s)
          when 'env_test' then env_test
          when 'env_export' then env_exporter
          when 'env_choose' then env_choisir
          when 'env_send' then env_envoyer
          when 'env_alleger' then env_optimiser if env_trop_lourd?
          when 'env_open' then UI.openURL(@env[:lien]) if @env[:lien]
          end
          push_state
        end

        def num(v)
          v.is_a?(Numeric) ? v.to_f : v.to_s.tr(',', '.').to_f
        end

        def switch_tab(t)
          return unless %w[import relier ajuster controle envoyer].include?(t)
          return if t == @tab
          stop_tool if @rel[:phase] == 'picking' || @adj[:picking]
          if @session
            keep = (t == 'ajuster') || (t == 'relier' && @session.source == :relier)
            unless keep
              cancel_session
              @status = 'Aperçu annulé.'
            end
          end
          if t == 'ajuster'
            if @session
              @adj[:block] = Blocks.id(@session.inst)
            else
              adj_from_selection(false)
            end
          end
          @tab = t
          compute_checks if t == 'controle' && @checks.nil?
          env_test if t == 'envoyer' && @env[:moi].nil? && !@env[:cle].empty?
        end

        def stop_tool
          Sketchup.active_model.select_tool(nil) if @tool
          @tool = nil
        end

        def cancel_session
          @session.cancel if @session
          @session = nil
          if @rel[:phase] == 'preview'
            @rel[:phase] = 'idle'
            @rel[:result] = nil
          end
        end

        # ---------------------------------------------------------------- état
        def push_state
          return unless @dlg
          @dlg.execute_script("setState(#{JSON.generate(state)})")
        end

        def state
          model = Sketchup.active_model
          Blocks.fix_duplicates(model)
          blocks = Blocks.sorted(model)
          ids = blocks.map { |b| Blocks.id(b) }
          lks = links(model).select { |l| ids.include?(l['fixed']) && ids.include?(l['moving']) }
          linked = lks.flat_map { |l| [l['fixed'], l['moving']] }
          if @session && !@session.valid?
            @session = nil
            @rel[:phase] = 'idle' if @rel[:phase] == 'preview'
          end
          @rel[:phase] = 'idle' if @rel[:phase] == 'preview' && !(@session && @session.source == :relier)
          ensure_defaults(model, ids, linked)
          s = @session
          adj_b = @adj[:block] && Blocks.find(@adj[:block], model)
          {
            model: model.title.to_s.empty? ? 'Modèle sans titre' : "#{model.title}.skp",
            tab: @tab,
            levels: LEVELS,
            status: @status.to_s,
            done: { import: !blocks.empty?, relier: !lks.empty?, ajuster: false, controle: false, envoyer: !@env[:lien].nil? },
            blocks: blocks.map { |b| Blocks.info(b).merge(linked: linked.include?(Blocks.id(b))) },
            imp: {
              dir: @dir, recent: recent, recursive: @recursive,
              files: @files, levels: @file_levels, placement: @placement, opts: @opts
            },
            rel: {
              fixed: @rel[:fixed], moving: @rel[:moving], method: @rel[:method], level: @rel[:level],
              radius: @rel[:radius], orient: @rel[:orient], thick: @rel[:thick], phase: @rel[:phase],
              prompt: @rel[:prompt], pairs: @rel[:pairs], result: @rel[:result],
              repeat: %w[points surfaces].include?(@rel[:method])
            },
            compare: s ? s.showing.to_s : 'after',
            adj: {
              block: @adj[:block], session: !s.nil?, source: s ? s.source.to_s : nil,
              has_undo: s ? s.undo? : false, delta: s ? delta_text(s) : '',
              plane: @adj[:plane], step_rot: @adj[:step_rot], pivot: @adj[:pivot],
              pivot_set: !@adj[:pivot_pt].nil?, mode: @adj[:mode], step_move: @adj[:step_move],
              ref_set: !@adj[:ref_local].nil?, ref: ref_coords(adj_b), ref_seq: @adj[:ref_seq],
              picking: @adj[:picking]
            },
            xray: model.rendering_options['ModelTransparency'] ? true : false,
            cut: Sections.kind(model),
            links: lks.map { |l| link_view(l, model) },
            checks: @checks,
            env: env_state
          }
        end

        def ensure_defaults(model, ids, linked)
          @rel[:fixed] = nil unless ids.include?(@rel[:fixed])
          @rel[:moving] = nil unless ids.include?(@rel[:moving])
          if @rel[:fixed].nil?
            ref = Blocks.reference(model)
            @rel[:fixed] = ref ? Blocks.id(ref) : ids.first
          end
          if @rel[:moving].nil? || @rel[:moving] == @rel[:fixed]
            others = ids - [@rel[:fixed]]
            @rel[:moving] = others.find { |i| !linked.include?(i) } || others.first
          end
          @adj[:block] = nil unless ids.include?(@adj[:block])
        end

        def ref_coords(inst)
          return nil unless inst && @adj[:ref_local]
          p = Geom::Point3d.new(*@adj[:ref_local]).transform(inst.transformation)
          { x: (p.x / CM).round(1), y: (p.y / CM).round(1), z: (p.z / CM).round(1) }
        end

        def delta_text(s)
          c = s.inst.definition.bounds.center
          v = c.transform(s.current) - c.transform(s.orig)
          rt = Geo.rt_from(s.current * s.orig.inverse)
          rot = Fit.yaw(rt[0]) / DEG
          tilt = Math.acos([[rt[0][2][2], 1.0].min, -1.0].max) / DEG
          txt = "Écart au départ : X #{AssemblageScans.sgn(v.x / CM)} · Y #{AssemblageScans.sgn(v.y / CM)} · " \
                "Z #{AssemblageScans.sgn(v.z / CM)} cm · rotation #{AssemblageScans.fmt(rot, 2)}°"
          txt += " · inclinaison #{AssemblageScans.fmt(tilt, 2)}°" if tilt > 0.005
          txt
        end

        # ---------------------------------------------------------------- liaisons
        def links(model = Sketchup.active_model)
          JSON.parse(model.get_attribute(DICT, 'links', '[]').to_s)
        rescue JSON::ParserError
          []
        end

        def record_link(model, link)
          list = links(model).reject { |l| l['moving'] == link['moving'] && l['fixed'] == link['fixed'] }
          list << link
          model.set_attribute(DICT, 'links', JSON.generate(list))
        end

        def link_view(l, model)
          f = Blocks.find(l['fixed'], model)
          m = Blocks.find(l['moving'], model)
          q = l['quality'] || 'warn'
          {
            key: "#{l['fixed']}>#{l['moving']}", fixed: l['fixed'], moving: l['moving'],
            fixed_name: f ? Blocks.name(f) : '?', moving_name: m ? Blocks.name(m) : '?',
            method_label: METHOD_LABELS[l['method']] || l['method'].to_s,
            rms: l['rms_mm'] ? "#{AssemblageScans.fmt(l['rms_mm'], 0)} mm" : '—',
            quality: q, quality_label: QLABELS[q] || q
          }
        end

        # ---------------------------------------------------------------- importer
        def recent
          Sketchup.read_default(PREFS, 'recent', '').to_s.split('|').reject(&:empty?)
        end

        def add_recent(dir)
          list = [dir] + (recent - [dir])
          Sketchup.write_default(PREFS, 'recent', list.first(8).join('|'))
        end

        def norm_path(path)
          path.to_s.tr('\\', '/').sub(%r{/+\z}, '')
        end

        def pick_folder
          opts = { title: 'Choisir le dossier des scans (.skp)' }
          opts[:directory] = @dir if @dir
          dir = UI.select_directory(opts)
          open_folder(dir) if dir
        end

        def open_folder(dir)
          dir = norm_path(dir)
          return if dir.empty?
          unless File.directory?(dir)
            @status = "Dossier introuvable : #{dir}"
            return
          end
          @dir = dir
          add_recent(dir)
          scan
        end

        def scan
          @files = []
          return unless @dir && File.directory?(@dir)
          pattern = @recursive ? '**/*.skp' : '*.skp'
          current = norm_path(Sketchup.active_model.path)
          list = begin
            Dir.glob(pattern, File::FNM_CASEFOLD, base: @dir)
          rescue ArgumentError
            Dir.chdir(@dir) { Dir.glob(pattern, File::FNM_CASEFOLD) }
          end
          rels = list.map { |f| f.dup.force_encoding('UTF-8') }
                     .reject { |f| File.basename(f).start_with?('~', 'AutoSave_') }
                     .reject { |f| norm_path(File.join(@dir, f)).casecmp?(current) == true }
                     .sort_by(&:downcase)
          @files = rels.map do |rel|
            @file_levels[rel] ||= guess_level(rel)
            size = begin
              File.size(File.join(@dir, rel))
            rescue StandardError
              0
            end
            { rel: rel, size: size_text(size) }
          end
        end

        def size_text(b)
          return "#{AssemblageScans.fmt(b / 1_048_576.0, 1)} Mo" if b >= 1_048_576
          "#{[1, (b / 1024.0).round].max} Ko"
        end

        def guess_level(rel)
          b = File.basename(rel, '.*')
          return 'RDC' if b =~ /rdc|rez/i
          return "R+#{Regexp.last_match(1)}" if b =~ /R\s*\+\s*(\d)/i
          return "R-#{Regexp.last_match(1)}" if b =~ /R\s*-\s*(\d)/i
          return 'R-1' if b =~ /sous[\s_-]?sol/i
          return "R+#{Regexp.last_match(1)}" if b =~ /[ée]tage\s*_?(\d)/i
          ''
        end

        def do_import(rels)
          return @status = "Choisis d'abord un dossier." unless @dir
          return @status = 'Coche au moins un fichier.' if rels.empty?
          model = Sketchup.active_model
          return @status = "Ferme d'abord l'édition du groupe en cours." unless model.active_path.nil?
          cancel_session
          gap = 1.0 * MTR
          bounds = model.bounds
          start_x = bounds.empty? ? 0.0 : bounds.max.x + gap
          start_y = bounds.empty? ? 0.0 : bounds.min.y
          imported = []
          failed = []
          straightened = 0
          model.start_operation('Importer des scans', true)
          rels.each_with_index do |rel, i|
            Sketchup.set_status_text("Import #{i + 1}/#{rels.size} : #{rel}", SB_PROMPT)
            begin
              defn = model.definitions.load(File.join(@dir, rel))
              inst = model.entities.add_instance(defn, Geom::Transformation.new)
              Blocks.register(inst, File.basename(rel, '.*'), @file_levels[rel].to_s)
              imported << inst
            rescue StandardError => e
              failed << "#{rel} : #{e.message}"
            end
          end
          layout_grid(imported, start_x, start_y, gap) if @placement == 'grid' && !imported.empty?
          if @opts['straighten']
            imported.each do |inst|
              Sketchup.set_status_text("Redressement : #{Blocks.name(inst)}", SB_PROMPT)
              corr = Analysis.tilt_correction(inst)
              next unless corr
              inst.transform!(corr[0])
              straightened += 1
            end
          end
          imported.each { |inst| inst.set_attribute(DICT, 'import_tr', inst.transformation.to_a) }
          if @opts['tags']
            imported.each do |inst|
              lvl = inst.get_attribute(DICT, 'level').to_s
              tag = lvl.empty? ? "Scan #{Blocks.name(inst)}" : "Niveau #{lvl}"
              inst.layer = model.layers[tag] || model.layers.add(tag)
            end
          end
          if Blocks.reference(model).nil? && !imported.empty?
            ref = imported.min_by do |b|
              li = AssemblageScans.level_index(b.get_attribute(DICT, 'level'))
              [li.nil? ? 1 : 0, li || 0, Blocks.name(b)]
            end
            Blocks.set_reference(model, ref)
          end
          ref = Blocks.reference(model)
          ref.locked = true if ref && @opts['lock']
          model.commit_operation
          Sketchup.set_status_text('', SB_PROMPT)
          model.active_view.zoom_extents unless imported.empty?
          @checks = nil
          msg = "#{imported.size} scan#{imported.size > 1 ? 's' : ''} importé#{imported.size > 1 ? 's' : ''}"
          msg += ", #{straightened} redressé#{straightened > 1 ? 's' : ''}" if straightened > 0
          msg += ", #{failed.size} échec#{failed.size > 1 ? 's' : ''}" unless failed.empty?
          @status = "#{msg}."
          UI.messagebox("Fichiers non importés :\n\n#{failed.join("\n")}") unless failed.empty?
        end

        def layout_grid(insts, start_x, start_y, gap)
          cols = Math.sqrt(insts.size).ceil
          x = start_x
          y = start_y
          row = 0.0
          insts.each_with_index do |inst, i|
            if i > 0 && (i % cols).zero?
              x = start_x
              y += row + gap
              row = 0.0
            end
            bb = inst.bounds
            v = Geom::Vector3d.new(x - bb.min.x, y - bb.min.y, 0)
            inst.transform!(Geom::Transformation.translation(v)) if v.valid?
            x += bb.width + gap
            row = [row, bb.height].max
          end
        end

        # ---------------------------------------------------------------- blocs
        def with_block(bid)
          b = Blocks.find(bid)
          return @status = 'Bloc introuvable.' unless b
          yield b
        end

        def block_level(bid, level)
          with_block(bid) do |b|
            m = b.model
            m.start_operation('Niveau du bloc', true)
            b.set_attribute(DICT, 'level', level.to_s)
            m.commit_operation
            @checks = nil
          end
        end

        def block_ref(bid)
          with_block(bid) do |b|
            m = b.model
            m.start_operation('Bloc de référence', true)
            Blocks.set_reference(m, b)
            m.commit_operation
            @rel[:fixed] = bid
            @status = "« #{Blocks.name(b)} » est le bloc de référence."
          end
        end

        def block_toggle(bid, what)
          with_block(bid) do |b|
            cancel_session if @session && @session.inst == b
            m = b.model
            m.start_operation(what == :hidden ? 'Afficher / masquer' : 'Verrouiller', true)
            if what == :hidden
              b.hidden = !b.hidden?
            else
              b.locked = !b.locked?
            end
            m.commit_operation
          end
        end

        def block_remove(bid)
          with_block(bid) do |b|
            msg = "Retirer « #{Blocks.name(b)} » de l'assemblage ?\nLe scan reste dans le modèle, il n'est plus suivi par le panneau."
            next unless UI.messagebox(msg, MB_YESNO) == IDYES
            cancel_session if @session && @session.inst == b
            m = b.model
            m.start_operation("Retirer de l'assemblage", true)
            b.attribute_dictionaries.delete(DICT) if b.attribute_dictionaries
            m.commit_operation
            @checks = nil
          end
        end

        def block_select(bid)
          with_block(bid) do |b|
            m = b.model
            m.selection.clear
            m.selection.add(b)
            m.active_view.zoom(b)
          end
        end

        def add_selection
          model = Sketchup.active_model
          sel = model.selection.select do |e|
            (e.is_a?(Sketchup::Group) || e.is_a?(Sketchup::ComponentInstance)) &&
              e.parent == model && !Blocks.id(e)
          end
          return @status = 'Sélectionne des groupes ou composants (au premier niveau) à ajouter.' if sel.empty?
          model.start_operation("Ajouter à l'assemblage", true)
          sel.each do |e|
            bname = e.name.to_s.empty? ? e.definition.name.to_s : e.name.to_s
            Blocks.register(e, bname, '')
          end
          Blocks.set_reference(model, sel.first) if Blocks.reference(model).nil?
          model.commit_operation
          @checks = nil
          @status = "#{sel.size} bloc#{sel.size > 1 ? 's' : ''} ajouté#{sel.size > 1 ? 's' : ''}."
        end

        # ---------------------------------------------------------------- relier
        def rel_set(k, v)
          return if @rel[:phase] == 'picking' || @rel[:phase] == 'computing'
          cancel_session if @rel[:phase] == 'preview'
          case k
          when 'fixed' then @rel[:fixed] = v.to_s
          when 'moving' then @rel[:moving] = v.to_s
          when 'method'
            if %w[auto points surfaces stair].include?(v.to_s)
              @rel[:method] = v.to_s
              @rel[:radius] = 2.0 if v.to_s == 'stair'
              @rel[:radius] = 3.0 if v.to_s == 'auto' && @rel[:radius] < 3.0
              @rel[:flip] = false
            end
          when 'level' then @rel[:level] = v ? true : false
          when 'radius' then @rel[:radius] = num(v).clamp(0.5, 20.0)
          when 'orient' then @rel[:orient] = v.to_s == 'close' ? 'close' : 'unknown'
          when 'thick' then @rel[:thick] = [num(v), 0.0].max
          end
        end

        def rel_swap
          return unless @rel[:phase] == 'idle'
          @rel[:fixed], @rel[:moving] = @rel[:moving], @rel[:fixed]
        end

        def rel_start
          cancel_session
          model = Sketchup.active_model
          f = Blocks.find(@rel[:fixed], model)
          m = Blocks.find(@rel[:moving], model)
          return @status = 'Choisis deux blocs différents.' unless f && m && f != m
          return @status = "Ferme d'abord l'édition du groupe en cours." unless model.active_path.nil?
          if m.locked?
            q = "Le bloc « #{Blocks.name(m)} » est verrouillé. Le déverrouiller pour pouvoir le placer ?"
            return unless UI.messagebox(q, MB_YESNO) == IDYES
            model.start_operation('Déverrouiller', true)
            m.locked = false
            model.commit_operation
          end
          words = {
            'auto' => ['un point bien reconnaissable', 'le même point'],
            'points' => ['un point', 'le même point'],
            'surfaces' => ['une surface (mur, sol, plafond)', 'la surface correspondante'],
            'stair' => ["une marche de l'escalier", 'la même marche']
          }[@rel[:method]]
          mi = Blocks.info(m)
          fi = Blocks.info(f)
          steps = [
            { id: mi[:id], name: mi[:name], color: mi[:color], prompt: "Clique #{words[0]} sur « #{mi[:name]} » (bloc à placer)" },
            { id: fi[:id], name: fi[:name], color: fi[:color], prompt: "Clique #{words[1]} sur « #{fi[:name]} » (bloc fixe)" }
          ]
          repeat = %w[points surfaces].include?(@rel[:method])
          @rel[:phase] = 'picking'
          @rel[:pairs] = 0
          @rel[:prompt] = steps[0][:prompt]
          @rel[:flip] = false
          prompt_cb = lambda do |text, n|
            @rel[:prompt] = text
            @rel[:pairs] = n
            push_state
          end
          done_cb = ->(picks) { safe { rel_picked(picks) } }
          @tool = PickTool.new(steps, repeat, prompt_cb, done_cb)
          model.select_tool(@tool)
        end

        def rel_picked(picks)
          @tool = nil
          if picks.nil? || picks.empty?
            @rel[:phase] = 'idle' if @rel[:phase] == 'picking'
            push_state
            return
          end
          @rel[:picks] = picks
          @rel[:phase] = 'computing'
          push_state
          UI.start_timer(0.05, false) { safe { rel_compute } }
        end

        def rel_compute
          model = Sketchup.active_model
          f = Blocks.find(@rel[:fixed], model)
          m = Blocks.find(@rel[:moving], model)
          picks = @rel[:picks]
          unless f && m && picks
            @rel[:phase] = 'idle'
            return push_state
          end
          meth = @rel[:method]
          rt = nil
          rms = nil
          extra = ''
          q = 'warn'
          case meth
          when 'auto', 'stair'
            Sketchup.set_status_text('Recalage en cours…', SB_PROMPT)
            res = ICP.auto(Sampler.world(f), Sampler.world(m), picks[1][:pt], picks[0][:pt],
                           @rel[:radius] * MTR, @rel[:level], @rel[:orient] != 'close')
            Sketchup.set_status_text('', SB_PROMPT)
            unless res
              @rel[:phase] = 'idle'
              @status = 'Pas assez de surfaces autour des points cliqués : augmente la zone commune ou clique ailleurs.'
              return push_state
            end
            rt = res[:rt]
            rms = res[:rms]
            rms_mm = rms ? rms / CM * 10 : nil
            q = if rms_mm && rms_mm <= 10 && res[:inliers] >= 0.25 then 'ok'
                elsif rms_mm && rms_mm <= 25 && res[:inliers] >= 0.12 then 'warn'
                else 'bad'
                end
            extra = "Recouvrement #{(res[:inliers] * 100).round} % sur la zone commune"
          when 'points'
            src = picks.each_slice(2).map { |a, _| a[:pt] }
            dst = picks.each_slice(2).map { |_, b| b[:pt] }
            r, t = if !@rel[:level] && src.size >= 3 && Fit.non_collinear?(src)
                     Fit.fit_3d(src, dst)
                   else
                     Fit.fit_level(src, dst)
                   end
            rt = [r, t]
            if src.size > 1
              res = Fit.residuals(r, t, src, dst)
              rms = Math.sqrt(res.inject(0.0) { |s, e| s + e * e } / res.size)
              mm = rms / CM * 10
              q = mm <= 15 ? 'ok' : (mm <= 40 ? 'warn' : 'bad')
            end
            extra = "#{src.size} paire#{src.size > 1 ? 's' : ''}#{src.size == 1 ? ' : translation seule, pas de contrôle' : ''}"
          when 'surfaces'
            pairs = []
            picks.each_slice(2) do |a, b|
              pm = Analysis.plane_from_pick(a)
              pf = Analysis.plane_from_pick(b)
              next unless pm && pf
              pairs << { pm: pm[0], nm: pm[1], pf: pf[0], nf: pf[1], thick: @rel[:thick] * CM, flip: @rel[:flip] }
            end
            if pairs.empty?
              @rel[:phase] = 'idle'
              @status = 'Aucune surface reconnue : clique bien sur les faces du scan.'
              return push_state
            end
            res = Solver.surfaces(pairs, Fit.centroid(pairs.map { |p| p[:pm] }))
            rt = res[:rt]
            rms = res[:rms]
            mm = rms / CM * 10
            q = mm <= 5 ? 'ok' : (mm <= 20 ? 'warn' : 'bad')
            extra = "#{pairs.size} contrainte#{pairs.size > 1 ? 's' : ''}" \
                    "#{@rel[:thick] > 0 ? " · écart #{AssemblageScans.fmt(@rel[:thick], 1)} cm" : ' · même plan'}"
          end
          delta = Geo.to_tr(rt)
          c = m.definition.bounds.center.transform(m.transformation)
          dz = (c.transform(delta).z - c.z) / MTR
          rms_mm = rms ? rms / CM * 10 : nil
          link = { 'fixed' => Blocks.id(f), 'moving' => Blocks.id(m), 'method' => meth,
                   'rms_mm' => rms_mm, 'quality' => q }
          @session = Session.new(m, delta * m.transformation, :relier, link)
          @rel[:result] = {
            quality: q, quality_label: QLABELS[q],
            rms: rms_mm ? "#{AssemblageScans.fmt(rms_mm, 0)} mm" : '—',
            rot: "#{AssemblageScans.fmt(Fit.yaw(rt[0]) / DEG, 1)}°",
            dz: "#{AssemblageScans.sgn(dz, 2)} m",
            extra: extra
          }
          @rel[:phase] = 'preview'
          push_state
        end

        def rel_cancel
          if @rel[:phase] == 'picking'
            stop_tool
            @rel[:phase] = 'idle'
          else
            cancel_session
          end
          @rel[:result] = nil
          @status = 'Liaison annulée.'
        end

        def rel_flip
          return unless @rel[:phase] == 'preview' && @rel[:method] == 'surfaces'
          cancel_session
          @rel[:flip] = !@rel[:flip]
          rel_compute
        end

        def rel_validate
          s = @session
          return unless s && s.source == :relier
          link = s.link.merge('at' => Time.now.strftime('%d/%m/%Y %H:%M'))
          ok = s.commit("Relier « #{Blocks.name(s.inst)} »") { record_link(s.inst.model, link) }
          @session = nil
          @rel[:phase] = 'idle'
          @rel[:result] = nil
          @rel[:picks] = nil
          @rel[:moving] = nil
          @checks = nil
          @status = ok ? 'Liaison validée.' : "Le bloc n'existe plus."
        end

        def reajuster
          return unless @session
          @adj[:block] = Blocks.id(@session.inst)
          @tab = 'ajuster'
        end

        # ---------------------------------------------------------------- ajuster
        def adj_from_selection(explicit)
          sel = Sketchup.active_model.selection.find { |e| Blocks.id(e) }
          if sel
            if @session && @session.inst != sel
              cancel_session
            end
            @adj[:block] = Blocks.id(sel)
            @adj[:ref_local] = nil
          elsif explicit
            @status = 'Aucun bloc dans la sélection.'
          end
        end

        def adj_set(k, v)
          case k
          when 'block'
            return if v.to_s == @adj[:block].to_s
            cancel_session if @session
            @adj[:block] = v.to_s.empty? ? nil : v.to_s
            @adj[:ref_local] = nil
          when 'plane' then @adj[:plane] = v.to_s if %w[xy yz xz].include?(v.to_s)
          when 'step_rot' then @adj[:step_rot] = num(v).clamp(0.01, 90.0)
          when 'pivot'
            @adj[:pivot] = v.to_s if %w[center point origin].include?(v.to_s)
            adj_pick(:pivot) if @adj[:pivot] == 'point' && @adj[:pivot_pt].nil?
          when 'mode' then @adj[:mode] = v.to_s == 'abs' ? 'abs' : 'rel'
          when 'step_move' then @adj[:step_move] = num(v).clamp(0.01, 100.0)
          end
        end

        def adj_inst
          @adj[:block] ? Blocks.find(@adj[:block]) : nil
        end

        def ensure_session
          inst = adj_inst
          unless inst
            @status = 'Choisis le bloc à ajuster.'
            return nil
          end
          return @session if @session && @session.inst == inst
          cancel_session if @session
          if inst.locked?
            @status = "« #{Blocks.name(inst)} » est verrouillé : déverrouille-le dans l'onglet Importer pour le déplacer."
            return nil
          end
          @session = Session.new(inst, inst.transformation, :ajuster)
        end

        def current_center(s)
          s.inst.definition.bounds.center.transform(s.current)
        end

        def adj_rotate(angle)
          return if angle.zero?
          s = ensure_session
          return unless s
          s.compare(:after)
          axis = { 'xy' => Z_AXIS, 'yz' => X_AXIS, 'xz' => Y_AXIS }[@adj[:plane]] || Z_AXIS
          pivot = case @adj[:pivot]
                  when 'point' then @adj[:pivot_pt] ? Geom::Point3d.new(*@adj[:pivot_pt]) : current_center(s)
                  when 'origin' then ORIGIN
                  else current_center(s)
                  end
          s.push(Geom::Transformation.rotation(pivot, axis, angle * DEG) * s.current)
        end

        def adj_move(dx, dy, dz)
          return if dx.zero? && dy.zero? && dz.zero?
          s = ensure_session
          return unless s
          s.push(Geom::Transformation.translation(Geom::Vector3d.new(dx * CM, dy * CM, dz * CM)) * s.current)
        end

        def adj_nudge(axis, sign)
          st = @adj[:step_move] * (sign >= 0 ? 1 : -1)
          case axis
          when 'x' then adj_move(st, 0, 0)
          when 'y' then adj_move(0, st, 0)
          when 'z' then adj_move(0, 0, st)
          end
        end

        def adj_place(x, y, z)
          s = ensure_session
          return unless s
          unless @adj[:ref_local]
            @status = "Choisis d'abord le point du bloc à placer."
            return
          end
          cur = Geom::Point3d.new(*@adj[:ref_local]).transform(s.current)
          v = Geom::Point3d.new(x * CM, y * CM, z * CM) - cur
          s.push(Geom::Transformation.translation(v) * s.current) if v.valid?
        end

        def adj_import
          s = ensure_session
          return unless s
          a = s.inst.get_attribute(DICT, 'import_tr')
          return @status = "Position d'import inconnue pour ce bloc." unless a.is_a?(Array) && a.size == 16
          s.push(Geom::Transformation.new(a))
        end

        def adj_pick(kind)
          inst = adj_inst
          if kind == :ref && inst.nil?
            @status = 'Choisis le bloc à ajuster.'
            return
          end
          @session.compare(:after) if @session
          stop_tool
          bi = inst ? Blocks.info(inst) : nil
          step = if kind == :ref
                   { id: bi[:id], name: bi[:name], color: bi[:color], prompt: "Clique le point de « #{bi[:name]} » à placer" }
                 else
                   { id: nil, name: '', color: '#1f6feb', prompt: 'Clique le point de pivot de la rotation' }
                 end
          @adj[:picking] = step[:prompt]
          done = lambda do |picks|
            safe do
              @tool = nil
              @adj[:picking] = nil
              if picks && !picks.empty?
                pt = picks[0][:pt]
                if kind == :ref
                  b = adj_inst
                  if b
                    @adj[:ref_local] = Geo.pt(Geom::Point3d.new(*pt).transform(b.transformation.inverse))
                    @adj[:ref_seq] += 1
                    @adj[:mode] = 'abs'
                  end
                else
                  @adj[:pivot_pt] = pt
                  @adj[:pivot] = 'point'
                end
              end
              push_state
            end
          end
          @tool = PickTool.new([step], false, nil, done)
          Sketchup.active_model.select_tool(@tool)
        end

        def adj_validate
          s = @session
          return @status = 'Aucun réglage en cours.' unless s
          link = s.link ? s.link.merge('at' => Time.now.strftime('%d/%m/%Y %H:%M'), 'adjusted' => true) : nil
          title = s.source == :relier ? "Relier « #{Blocks.name(s.inst)} »" : "Ajuster « #{Blocks.name(s.inst)} »"
          ok = s.commit(title) { record_link(s.inst.model, link) if link }
          @session = nil
          if s.source == :relier
            @rel[:phase] = 'idle'
            @rel[:result] = nil
            @rel[:picks] = nil
            @rel[:moving] = nil
          end
          @checks = nil
          @status = ok ? 'Position validée.' : "Le bloc n'existe plus."
        end

        def adj_cancel
          return unless @session
          cancel_session
          @status = 'Réglages annulés.'
        end

        # ---------------------------------------------------------------- vues
        def focus_blocks
          if @session
            list = [@session.inst]
            if @session.source == :relier
              f = Blocks.find(@rel[:fixed])
              list << f if f
            end
            list
          elsif @tab == 'ajuster' && adj_inst
            [adj_inst]
          else
            Blocks.all
          end
        end

        def cut_plan
          insts = focus_blocks
          return @status = 'Aucun bloc à couper.' if insts.empty?
          main = insts.first
          fc = Analysis.floor_ceiling(main)
          z = fc ? fc[0] + 1.2 * MTR : main.bounds.min.z + 1.2 * MTR
          Sections.plan(insts, z)
        end

        def cut_vertical
          insts = focus_blocks
          return @status = 'Aucun bloc à couper.' if insts.empty?
          pt = if @session && @session.source == :relier && @rel[:picks]
                 Geom::Point3d.new(*@rel[:picks][1][:pt])
               elsif @adj[:pivot] == 'point' && @adj[:pivot_pt]
                 Geom::Point3d.new(*@adj[:pivot_pt])
               else
                 insts.first.bounds.center
               end
          Sections.vertical(insts, pt)
        end

        # ---------------------------------------------------------------- contrôler
        def median(a)
          s = a.sort
          n = s.size
          n.odd? ? s[n / 2] : (s[n / 2 - 1] + s[n / 2]) / 2.0
        end

        def compute_checks
          model = Sketchup.active_model
          blocks = Blocks.all(model)
          per = {}
          blocks.each do |b|
            li = AssemblageScans.level_index(b.get_attribute(DICT, 'level'))
            next unless li
            Sketchup.set_status_text("Analyse : #{Blocks.name(b)}", SB_PROMPT)
            fc = Analysis.floor_ceiling(b)
            (per[li] ||= []) << fc if fc
          end
          Sketchup.set_status_text('', SB_PROMPT)
          checks = []
          keys = per.keys.sort
          keys.each do |li|
            h = (median(per[li].map(&:last)) - median(per[li].map(&:first))) / MTR
            ok = h >= 2.0 && h <= 4.5
            checks << { label: "Hauteur sous plafond #{AssemblageScans.level_name(li)}",
                        value: "#{AssemblageScans.fmt(h, 2)} m", status: ok ? 'ok' : 'warn',
                        text: ok ? 'OK' : 'À vérifier', hint: nil }
          end
          keys.each_cons(2) do |a, b|
            next unless b == a + 1
            slab = (median(per[b].map(&:first)) - median(per[a].map(&:last))) / CM
            ok = slab >= 10 && slab <= 45
            text = if ok then 'Plausible'
                   elsif slab < 10 then 'Trop fine ?'
                   else 'Trop épaisse ?'
                   end
            checks << { label: "Dalle #{AssemblageScans.level_name(a)} / #{AssemblageScans.level_name(b)}",
                        value: "#{AssemblageScans.fmt(slab, 0)} cm", status: ok ? 'ok' : 'warn', text: text,
                        hint: ok ? nil : "Vérifie la liaison #{AssemblageScans.level_name(a)} → #{AssemblageScans.level_name(b)}" }
          end
          ids = links(model).flat_map { |l| [l['fixed'], l['moving']] }
          blocks.each do |b|
            next if Blocks.ref?(b) || ids.include?(Blocks.id(b))
            checks << { label: "« #{Blocks.name(b)} »", value: '', status: 'warn', text: 'Non relié',
                        hint: "Relie-le dans l'onglet Relier" }
          end
          if blocks.any? { |b| AssemblageScans.level_index(b.get_attribute(DICT, 'level')).nil? }
            checks << { label: 'Blocs sans niveau', value: '', status: 'info', text: 'Info',
                        hint: "Donne un niveau aux blocs (onglet Importer) pour contrôler les dalles." }
          end
          @checks = checks
        end

        def report
          model = Sketchup.active_model
          path = UI.savepanel('Enregistrer le rapport', '', 'rapport_assemblage.txt')
          return unless path
          compute_checks if @checks.nil?
          lines = ["Rapport d'assemblage — #{model.title.to_s.empty? ? 'modèle sans titre' : model.title}",
                   "Date : #{Time.now.strftime('%d/%m/%Y %H:%M')}", '', 'BLOCS']
          Blocks.sorted(model).each do |b|
            lvl = b.get_attribute(DICT, 'level').to_s
            lines << "- #{Blocks.name(b)}#{lvl.empty? ? '' : " (#{lvl})"}#{Blocks.ref?(b) ? ' — référence' : ''}"
          end
          lines << ''
          lines << 'LIAISONS'
          links(model).each do |l|
            v = link_view(l, model)
            lines << "- #{v[:moving_name]} → #{v[:fixed_name]} : #{v[:method_label]}, écart #{v[:rms]}, " \
                     "#{v[:quality_label]}#{l['adjusted'] ? ', réglé à la main' : ''} (#{l['at']})"
          end
          lines << ''
          lines << 'CONTRÔLES'
          @checks.each do |c|
            lines << "- #{c[:label]} : #{c[:value]} #{c[:text]}#{c[:hint] ? " — #{c[:hint]}" : ''}"
          end
          File.write(path, lines.join("\r\n"))
          @status = "Rapport enregistré : #{File.basename(path)}"
        end

        def merge
          model = Sketchup.active_model
          blocks = Blocks.all(model)
          return @status = 'Aucun bloc à regrouper.' if blocks.empty?
          return @status = "Ferme d'abord l'édition du groupe en cours." unless model.active_path.nil?
          q = "Regrouper les #{blocks.size} blocs dans un seul groupe « Assemblage scans » ?\n" \
              "Tu pourras toujours l'éclater ensuite."
          return unless UI.messagebox(q, MB_YESNO) == IDYES
          cancel_session
          model.start_operation('Regrouper les scans', true)
          blocks.each { |b| b.locked = false if b.locked? }
          grp = model.entities.add_group(blocks)
          grp.name = 'Assemblage scans'
          model.commit_operation
          @checks = nil
          @status = 'Modèle regroupé dans le groupe « Assemblage scans ».'
        end

        # ---------------------------------------------------------------- envoyer au site OC³ Logements
        # Clé d'accès personnelle (site : Mon compte → Clés d'accès), envoi du GLB par l'API, puis ouverture
        # du formulaire du nouveau logement dans le navigateur, prérempli avec le scan et les niveaux des blocs.
        def env_init
          @env = {
            url: Sketchup.read_default(PREFS, 'oc3_url', SITE_OC3).to_s,
            cle: Sketchup.read_default(PREFS, 'oc3_cle', '').to_s,
            outil: Sketchup.read_default(PREFS, 'oc3_outil', '').to_s,
            moi: nil, bats: nil, bat: '', fichier: nil, phase: 'idle', lien: nil,
            cible: 'existant', type_bat: 'maison', skp: Sketchup.read_default(PREFS, 'oc3_skp', false) ? true : false
          }
          @requetes = []
        end

        def mo(o)
          "#{(o / 1_048_576.0).round(1).to_s.tr('.', ',')} Mo"
        end

        def env_state
          e = @env
          f = e[:fichier] && File.exist?(e[:fichier]) ? e[:fichier] : nil
          {
            url: e[:url], cle_ok: !e[:cle].empty?, cle_apercu: e[:cle].empty? ? '' : "#{e[:cle][0, 12]}…",
            outil: e[:outil], outil_ok: !e[:outil].empty? && File.exist?(File.join(e[:outil], 'optimiser_scan.mjs')),
            moi: e[:moi], bats: e[:bats], bat: e[:bat],
            fichier: f ? { nom: File.basename(f), taille: File.size(f) } : nil,
            limite: LIMITE_SCAN, phase: e[:phase], lien: e[:lien], niveaux: niveaux_modele,
            cible: e[:cible], type_bat: e[:type_bat], skp: e[:skp], skp_info: skp_modele
          }
        end

        # niveaux couverts par les blocs (RDC, R+1…) : étage le plus bas et nombre de niveaux
        def niveaux_modele
          ids = Blocks.all.map { |b| AssemblageScans.level_index(b.get_attribute(DICT, 'level')) }.compact.uniq.sort
          return { etage: 0, niveaux: 1, texte: 'non renseignés (onglet Importer)' } if ids.empty?
          n = ids.last - ids.first + 1
          bas = AssemblageScans.level_name(ids.first)
          { etage: ids.first, niveaux: n, texte: n > 1 ? "#{bas} → #{AssemblageScans.level_name(ids.last)} (#{n} niveaux)" : bas }
        end

        # requête vers l'API du site (pile réseau de SketchUp : certificats du système)
        def env_http(methode, chemin, corps = nil, type = nil, &fin)
          url = "#{@env[:url]}/api#{chemin}"
          req = Sketchup::Http::Request.new(url, methode == 'POST' ? Sketchup::Http::POST : Sketchup::Http::GET)
          h = { 'Authorization' => "Bearer #{@env[:cle]}", 'Accept' => 'application/json' }
          h['Content-Type'] = type if type
          req.headers = h
          req.body = corps if corps
          @requetes << req # garder une référence tant que la requête court
          req.start do |rq, rep|
            @requetes.delete(rq)
            d = begin
              JSON.parse(rep.body.to_s)
            rescue StandardError
              {}
            end
            safe do
              fin.call(rep.status_code.to_i, d)
              push_state
            end
          end
        end

        def env_set(k, v)
          case k
          when 'url'
            v = v.strip.sub(%r{/+\z}, '')
            v = SITE_OC3 if v.empty?
            @env[:url] = v
            Sketchup.write_default(PREFS, 'oc3_url', v)
            @env[:moi] = nil
            @env[:bats] = nil
          when 'cle'
            @env[:cle] = v.strip
            Sketchup.write_default(PREFS, 'oc3_cle', @env[:cle])
            @env[:moi] = nil
            @env[:bats] = nil
            env_test unless @env[:cle].empty?
          when 'outil'
            @env[:outil] = v.strip.tr('\\', '/').sub(%r{/+\z}, '')
            Sketchup.write_default(PREFS, 'oc3_outil', @env[:outil])
            env_optimiser if env_trop_lourd?
          when 'bat'
            @env[:bat] = v
          when 'cible'
            @env[:cible] = v == 'nouveau' ? 'nouveau' : 'existant'
          when 'type_bat'
            @env[:type_bat] = v == 'immeuble' ? 'immeuble' : 'maison'
          when 'skp'
            @env[:skp] = v ? true : false
            Sketchup.write_default(PREFS, 'oc3_skp', @env[:skp])
          end
        end

        def env_test
          return @status = "Coller d'abord la clé d'accès (site : Mon compte → Clés d'accès)." if @env[:cle].empty?
          @status = 'Connexion au site…'
          env_http('GET', '/auth/moi') do |code, d|
            m = d['moi']
            if code == 200 && m
              @env[:moi] = { email: m['email'], role: m['role'] }
              if %w[pro admin].include?(m['role'])
                @status = "Connecté : #{m['email']}"
                env_batiments
              else
                @status = "Ce compte ne peut pas ajouter de logement : rôle entreprise, propriétaire ou admin requis."
              end
            else
              @env[:moi] = nil
              @status = code == 401 ? "Clé refusée : la vérifier ou en créer une nouvelle dans « Mon compte »." : "Site injoignable (#{code})."
            end
          end
        end

        def env_batiments
          env_http('GET', '/donnees') do |code, d|
            if code == 200
              @env[:bats] = Array(d['batiments']).select { |b| (b['_droits'] || {})['ajouterLogement'] }.map do |b|
                adr = (b['adresse'] || {})
                nom = b['nom'].to_s.empty? ? adr['label'].to_s : "#{b['nom']} · #{adr['ville']}"
                { id: b['id'], nom: nom }
              end.sort_by { |b| b[:nom].downcase }
            else
              @status = "Liste des bâtiments indisponible (#{code})."
            end
          end
        end

        def env_exporter
          model = Sketchup.active_model
          dir = File.join(ENV['TEMP'] || Dir.tmpdir, 'OC3_envoi')
          FileUtils.mkdir_p(dir)
          base = (model.title.to_s.empty? ? 'scan' : model.title).gsub(/[^\w\-]+/, '_')
          path = File.join(dir, "#{base}.glb").tr('\\', '/')
          @status = 'Export GLB en cours… (jusqu’à une minute pour un gros scan)'
          @env[:phase] = 'export'
          push_state
          UI.start_timer(0.2, false) do
            safe do
              ok = begin
                File.delete(path) if File.exist?(path)
                model.export(path, { show_summary: false })
              rescue StandardError => e
                puts "[Assemblage scans] export GLB : #{e.message}"
                false
              end
              @env[:phase] = 'idle'
              if ok && File.exist?(path)
                @env[:fichier] = path
                @env[:lien] = nil
                @status = "Export terminé : #{mo(File.size(path))}."
                env_optimiser if File.size(path) > LIMITE_SCAN
              else
                @status = "Export GLB impossible ici : exporter à la main (Fichier → Exporter → Modèle 3D, format GLB), puis « Choisir un fichier »."
              end
              push_state
            end
          end
        end

        def env_trop_lourd?
          f = @env[:fichier]
          @env[:phase] == 'idle' && f && File.exist?(f) && File.size(f) > LIMITE_SCAN
        end

        def env_choisir
          dir = @env[:fichier] ? File.dirname(@env[:fichier]) : ''
          path = UI.openpanel('Choisir le scan à envoyer (GLB)', dir, 'Modèle 3D GLB|*.glb||')
          return unless path
          @env[:fichier] = path.tr('\\', '/')
          @env[:lien] = nil
          env_optimiser if File.size(path) > LIMITE_SCAN
        end

        # gros fichier : allègement avec tools/optimiser_scan.mjs du projet OC³ (Node.js), sans bloquer SketchUp
        def env_optimiser
          src = @env[:fichier]
          outil = @env[:outil].to_s
          script = File.join(outil, 'optimiser_scan.mjs')
          if outil.empty? || !File.exist?(script)
            return @status = "Fichier de #{mo(File.size(src))}, au-delà de 24 Mo : indiquer le dossier « tools » du projet OC³ " \
                             "(Allègement automatique) ou l'alléger avec tools/optimiser_scan.mjs."
          end
          dst = "#{src.sub(/\.glb\z/i, '')}_web.glb"
          log = File.join(File.dirname(dst), 'optimisation.log')
          @env[:phase] = 'optimisation'
          @status = "Allègement du scan (#{mo(File.size(src))})… environ 30 secondes"
          pid = begin
            Process.spawn('node', '--max-old-space-size=8192', script, src, dst, chdir: outil, out: log, err: log) # gros scans : mémoire élargie
          rescue StandardError => e
            @env[:phase] = 'idle'
            return @status = "Node.js introuvable (#{e.message}) : l'installer ou alléger le scan à la main."
          end
          @minuteur = UI.start_timer(1.0, true) do
            safe do
              fini = begin
                Process.wait(pid, Process::WNOHANG)
              rescue Errno::ECHILD
                pid
              end
              if fini
                UI.stop_timer(@minuteur)
                @env[:phase] = 'idle'
                if File.exist?(dst) && File.size(dst) <= LIMITE_SCAN
                  @status = "Scan allégé : #{mo(File.size(src))} → #{mo(File.size(dst))}."
                  @env[:fichier] = dst
                else
                  @status = "Allègement impossible : voir #{log}."
                end
                push_state
              end
            end
          end
        end

        def env_corps(f, bnd, nature, type_fichier, nom_part)
          nom = File.basename(f).dup.force_encoding('BINARY')
          nom_part = nom_part.encode('ASCII', invalid: :replace, undef: :replace, replace: '_')
          corps = ''.b
          corps << "--#{bnd}\r\nContent-Disposition: form-data; name=\"nature\"\r\n\r\n#{nature}\r\n".b
          corps << "--#{bnd}\r\nContent-Disposition: form-data; name=\"nom\"\r\n\r\n".b << nom << "\r\n".b
          corps << "--#{bnd}\r\nContent-Disposition: form-data; name=\"fichier\"; filename=\"#{nom_part}\"\r\n".b
          corps << "Content-Type: #{type_fichier}\r\n\r\n".b
          corps << File.binread(f) << "\r\n--#{bnd}--\r\n".b
          corps
        end

        # envoie un fichier au site (Sketchup::Http, secours Net::HTTP), puis appelle le bloc avec la réponse
        def env_televerser(f, nature, type_fichier, nom_part, &suite)
          bnd = "----OC3#{rand(10**12)}"
          corps = env_corps(f, bnd, nature, type_fichier, nom_part)
          type = "multipart/form-data; boundary=#{bnd}"
          env_http('POST', '/fichiers', corps, type) do |code, d|
            if code == 201 && d['src']
              suite.call(d)
            else
              # secours : envoi par Net::HTTP si la pile réseau de SketchUp a refusé ou abîmé le fichier
              code2, d2 = env_envoi_net_http(corps, type)
              if code2 == 201 && d2['src']
                suite.call(d2)
              else
                @env[:phase] = 'idle'
                @status = "Envoi refusé (#{code2.zero? ? code : code2}) : #{d2['erreur'] || d['erreur'] || 'erreur inconnue'}"
              end
            end
          end
        end

        # fichier SketchUp du modèle ouvert, joint aux documents du logement
        def skp_modele
          m = Sketchup.active_model
          chemin = m.path.to_s
          return { ok: false, texte: 'Modèle jamais enregistré : l’enregistrer d’abord (Ctrl+S).' } if chemin.empty? || !File.exist?(chemin)
          t = File.size(chemin)
          nom = File.basename(chemin)
          if t > LIMITE_SCAN
            return { ok: false, taille: t, texte: "#{nom} : #{mo(t)}, au-delà de 24 Mo (limite du stockage gratuit du site)." }
          end
          { ok: true, taille: t, texte: "#{nom} · #{mo(t)}#{m.modified? ? ' · modifications non enregistrées : Ctrl+S avant l’envoi' : ''}" }
        end

        def env_envoyer
          f = @env[:fichier]
          return @status = "Coller la clé d'accès et tester la connexion." unless @env[:moi]
          return @status = "Exporter ou choisir d'abord le fichier GLB." unless f && File.exist?(f)
          return @status = "Fichier trop lourd (#{mo(File.size(f))}) : 24 Mo au plus." if File.size(f) > LIMITE_SCAN
          if @env[:skp]
            sk = skp_modele
            return @status = "Fichier SketchUp non joint : #{sk[:texte]} Décocher « Joindre le fichier SketchUp » pour envoyer le scan seul." unless sk[:ok]
          end
          @env[:phase] = 'envoi'
          @status = "Envoi du scan (#{mo(File.size(f))})…"
          env_televerser(f, 'scan', 'model/gltf-binary', 'scan.glb') do |d|
            if @env[:skp]
              chemin = Sketchup.active_model.path.to_s
              @status = "Envoi du fichier SketchUp (#{mo(File.size(chemin))})…"
              push_state
              env_televerser(chemin, 'document', 'application/octet-stream', File.basename(chemin)) { |doc| env_apres_envoi(d, doc) }
            else
              env_apres_envoi(d, nil)
            end
          end
        end

        def env_envoi_net_http(corps, type)
          require 'net/http'
          uri = URI("#{@env[:url]}/api/fichiers")
          http = Net::HTTP.new(uri.host, uri.port)
          http.use_ssl = uri.scheme == 'https'
          http.read_timeout = 300
          req = Net::HTTP::Post.new(uri)
          req['Authorization'] = "Bearer #{@env[:cle]}"
          req['Content-Type'] = type
          req.body = corps
          rep = http.request(req)
          [rep.code.to_i, (JSON.parse(rep.body.to_s) rescue {})]
        rescue StandardError => e
          [0, { 'erreur' => e.message }]
        end

        def env_apres_envoi(d, doc)
          niv = niveaux_modele
          q = { 'scan' => d['src'], 'nom' => File.basename(@env[:fichier]), 'taille' => d['taille'],
                'etage' => niv[:etage], 'niveaux' => niv[:niveaux] }
          if doc
            q['doc'] = doc['src']
            q['docnom'] = doc['nom']
            q['doctaille'] = doc['taille']
          end
          @env[:phase] = 'idle'
          if @env[:cible] == 'nouveau'
            # nouveau bâtiment (maison, immeuble) : formulaire du bâtiment, puis celui du logement
            q['type'] = @env[:type_bat]
            @env[:lien] = "#{@env[:url]}/#/b/nouveau?#{URI.encode_www_form(q)}"
            @status = 'Envoyé : saisir le bâtiment dans le navigateur, le formulaire du logement suit.'
          else
            q['b'] = @env[:bat] unless @env[:bat].to_s.empty?
            @env[:lien] = "#{@env[:url]}/#/l/nouveau?#{URI.encode_www_form(q)}"
            @status = 'Envoyé : le formulaire du logement s’ouvre dans le navigateur.'
          end
          UI.openURL(@env[:lien])
        end
      end
    end

    # =========================================================================
    # Panneau HTML
    # =========================================================================
    Panel::HTML = <<~'HTML'.freeze
      <!doctype html>
      <html lang="fr">
      <head>
      <meta charset="utf-8">
      <title>OC³ Logements · Assemblage scans</title>
      <link href="https://fonts.googleapis.com/css2?family=Manrope:wght@600;700;800&display=swap" rel="stylesheet">
      <style>
        :root{--bg:#fff;--fg:#1b1f24;--mut:#5b6270;--line:#e2e5ea;--line2:#eef0f3;--soft:#f6f7f9;--seg:#eef0f3;--card:#fff;
          --acc:#1f6feb;--accd:#174ea6;--accs:#f0f5ff;--accs2:#f7faff;--segacc:#e3eaf6;--ok:#146c2e;--oks:#e6f4ea;
          --warn:#8a4b00;--warns:#fff1db;--bad:#b42318;--bads:#fde8e6;--shadow:0 1px 2px rgba(16,24,40,.12)}
        @media (prefers-color-scheme: dark){:root{--bg:#1f1f22;--fg:#eceef1;--mut:#a3a9b3;--line:#3a3c42;--line2:#2f3136;
          --soft:#26272b;--seg:#2c2d32;--card:#26272b;--acc:#4b8ff7;--accd:#9cc0ff;--accs:#1c2a42;--accs2:#1b2333;
          --segacc:#26324a;--ok:#6fcf8a;--oks:#173524;--warn:#f0b35a;--warns:#3a2c12;--bad:#f28b82;--bads:#3d1d1b;
          --shadow:0 1px 2px rgba(0,0,0,.4)}}
        *{box-sizing:border-box}
        html,body{height:100%;margin:0}
        body{font:13px/1.4 "Segoe UI",system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--fg);
          display:flex;flex-direction:column;overflow:hidden}
        button,input,select{font:inherit;color:inherit}
        header{display:flex;align-items:center;gap:11px;padding:14px 16px 8px;background:linear-gradient(180deg,#0a0d13 0%,#10141c 100%);color:#fff}
        header .logo{width:40px;height:40px;border-radius:11px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);display:flex;align-items:center;justify-content:center;flex:none}
        .hdtxt{flex:1;min-width:0}
        .title{font:800 16px/1.2 "Manrope","Segoe UI",sans-serif;letter-spacing:-.015em;color:#fff}
        .title em{font-style:normal;color:#8db8ff}
        .title sup{font-size:.58em;vertical-align:.7em;line-height:0;margin-left:.03em}
        .sub{font-size:12px;color:var(--mut)}
        header .sub{font-size:11.5px;color:#9aa3b2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        header .iconbtn{background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.12);color:#d3d9e4}
        header .iconbtn:hover{background:rgba(255,255,255,.15)}
        nav{display:flex;align-items:flex-start;padding:6px 10px 13px;background:#10141c}
        .col{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--mut)}
        .txt{height:34px;padding:0 10px;border:1px solid var(--line);border-radius:8px;background:var(--card);width:100%;color:var(--fg)}
        .txt:focus{outline:0;border-color:var(--acc);box-shadow:0 0 0 3px rgba(31,111,235,.12)}
        .envdet summary{cursor:pointer;font-size:12px;color:var(--mut)}
        .envdet[open] summary{margin-bottom:8px}
        nav button{flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;padding:2px 0;border:0;background:none;
          color:#8b93a3;font-size:11.5px;cursor:pointer;position:relative}
        nav button::before{content:"";position:absolute;top:15px;left:calc(-50% + 17px);right:calc(50% + 17px);height:3px;border-radius:2px;background:rgba(255,255,255,.13)}
        nav button:first-child::before{display:none}
        nav button.done::before,nav button.on::before{background:var(--c)}
        nav button.done{color:#c9d1dd}
        nav button.on{color:#fff;font-weight:700}
        nav button:hover{color:#fff}
        .num{width:24px;height:24px;margin-top:4px;border-radius:7px;background:rgba(255,255,255,.09);color:#8b93a3;
          font:800 11px "Manrope","Segoe UI",sans-serif;display:flex;align-items:center;justify-content:center;transform:rotate(45deg)}
        .num>span{transform:rotate(-45deg);display:flex}
        .num.done{background:var(--c);color:#10141c}
        nav button.on .num{background:#10141c;color:var(--c);box-shadow:0 0 0 2.5px var(--c)}
        main{flex:1;min-height:0;overflow:auto;padding:16px 18px}
        .pane{display:none;flex-direction:column;gap:16px}
        .pane.on{display:flex}
        section{display:flex;flex-direction:column;gap:8px}
        .pane>section{border-left:3px solid var(--c2,var(--line));padding-left:11px}
        .lbl{font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--mut)}
        .row{display:flex;align-items:center;gap:8px}
        .between{justify-content:space-between}
        .grow{flex:1;min-width:0}
        .wide{width:100%}
        .w180{width:180px;flex:none}
        .right{text-align:right}
        .meta{font-size:12px;color:var(--mut)}
        .hint{font-size:12px;color:var(--mut);line-height:1.45}
        .note{font-size:12px;color:var(--mut);line-height:1.5;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--soft)}
        .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
        .btn{height:34px;padding:0 12px;border:1px solid var(--line);border-radius:8px;background:var(--card);cursor:pointer;font-weight:500}
        .btn:hover:not(:disabled){border-color:var(--acc)}
        .btn.on{border-color:var(--acc);background:var(--accs);color:var(--accd);font-weight:600}
        .btn.acc{border-color:var(--acc);color:var(--accd);font-weight:600}
        .btn.primary{background:#111827;border-color:#111827;color:#fff;font-weight:600}
        .btn.primary:hover:not(:disabled){background:#000;border-color:#000}
        @media (prefers-color-scheme: dark){.btn.primary{background:#f3f4f6;border-color:#f3f4f6;color:#111827}.btn.primary:hover:not(:disabled){background:#fff;border-color:#fff}}
        .btn.dashed{border-style:dashed}
        .btn:disabled{opacity:.45;cursor:default}
        .big{height:44px;border-radius:10px;font-size:14px}
        .link{border:0;background:none;padding:0;color:var(--accd);font-size:12px;font-weight:500;cursor:pointer;display:inline-flex;align-items:center;gap:4px}
        .link:disabled{opacity:.45;cursor:default}
        .iconbtn{width:32px;height:32px;padding:0;display:flex;align-items:center;justify-content:center;border:1px solid var(--line);
          border-radius:8px;background:var(--card);color:var(--mut);cursor:pointer;flex:none}
        .iconbtn.sm{width:28px;height:28px;border-radius:7px}
        .iconbtn.on{color:var(--acc);border-color:var(--acc)}
        .iconbtn.tall{height:auto;width:36px}
        .iconbtn:disabled{opacity:.45;cursor:default}
        .pathbox{flex:1;min-width:0;display:flex;align-items:center;gap:8px;height:34px;padding:0 10px;border:1px solid var(--line);
          border-radius:8px;background:var(--soft);white-space:nowrap;overflow:hidden;color:var(--fg)}
        .pathbox span{overflow:hidden;text-overflow:ellipsis}
        .check{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--mut);cursor:pointer}
        select.sm{height:28px;border:1px solid var(--line);border-radius:6px;background:var(--card);font-size:12px;padding:0 4px}
        input[type=checkbox]{width:16px;height:16px;margin:0;accent-color:var(--acc);flex:none}
        .list{display:flex;flex-direction:column;border:1px solid var(--line);border-radius:10px;overflow:hidden}
        .item{display:flex;align-items:center;gap:8px;padding:9px 10px;border-bottom:1px solid var(--line2)}
        .item:last-child{border-bottom:0}
        .item.col{flex-direction:column;align-items:stretch;gap:3px}
        .item.warnbg{background:var(--warns)}
        .bar{width:8px;height:28px;border-radius:3px;flex:none}
        .dot{width:10px;height:10px;border-radius:3px;flex:none}
        .name{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .plain{border:0;background:none;padding:0;text-align:left;cursor:pointer;max-width:100%;display:block}
        .badge{display:inline-block;padding:0 6px;border-radius:9px;background:var(--seg);font-size:11px;color:var(--mut)}
        .empty{color:var(--mut);padding:18px 0;text-align:center;font-size:12px}
        .seg{display:grid;gap:3px;padding:3px;border-radius:9px;background:var(--seg)}
        .seg button{height:30px;border:0;border-radius:7px;background:none;color:var(--mut);cursor:pointer;font-size:13px}
        .seg button.on{background:var(--card);color:var(--fg);font-weight:600;box-shadow:var(--shadow)}
        .seg button:disabled{cursor:default;opacity:.6}
        .seg.sm{padding:3px;border-radius:8px}
        .seg.sm button{height:24px;font-size:12px;border-radius:6px}
        .seg.tall button{height:40px;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.2;color:var(--fg);font-weight:600}
        .seg.tall small{font-size:11px;color:var(--mut);font-weight:400}
        .box .seg{background:var(--segacc)}
        .opts{display:flex;flex-direction:column;gap:0}
        .opt{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 0;border-top:1px solid var(--line2)}
        .opts > .opt:first-child{border-top:0}
        .ot{display:flex;flex-direction:column;gap:1px}
        .ot b{font-weight:500}
        .pick{display:flex;align-items:center;gap:10px;height:36px;padding:0 10px;border:1px solid var(--line);border-radius:8px;background:var(--soft)}
        .pick.acc{border-color:var(--acc);background:var(--card);box-shadow:0 0 0 3px rgba(31,111,235,.12)}
        .pick .pl{width:52px;font-size:12px;color:var(--mut);flex:none}
        .pick select{flex:1;min-width:0;border:0;background:transparent;font-weight:600;padding:0;outline:0}
        .col6{display:flex;flex-direction:column;gap:6px}
        .cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
        .card{display:flex;flex-direction:column;align-items:flex-start;gap:4px;padding:10px 12px;border:1px solid var(--line);
          border-radius:10px;background:var(--card);text-align:left;cursor:pointer}
        .card:disabled{cursor:default;opacity:.6}
        .card.on{border:1.5px solid var(--acc);background:var(--accs);opacity:1}
        .card b{display:flex;align-items:center;gap:7px;font-weight:600}
        .card.on b svg{color:var(--acc)}
        .card span{font-size:12px;color:var(--mut)}
        .box{display:flex;flex-direction:column;gap:10px;padding:14px;border:1.5px solid var(--acc);border-radius:12px;background:var(--accs2)}
        .box.tight{padding:10px 12px;gap:8px;border-radius:10px}
        .chip{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 8px;border-radius:11px;font-size:11.5px;font-weight:600;white-space:nowrap}
        .chip.ok{background:var(--oks);color:var(--ok)}
        .chip.warn{background:var(--warns);color:var(--warn)}
        .chip.bad{background:var(--bads);color:var(--bad)}
        .metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
        .metric{display:flex;flex-direction:column;gap:2px;padding:8px 10px;border-radius:8px;background:var(--card);border:1px solid var(--line2)}
        .metric span{font-size:11px;color:var(--mut)}
        .metric b{font-size:16px;font-weight:650;font-variant-numeric:tabular-nums}
        .grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
        .grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
        .grid3 .btn{font-size:12px;padding:0 6px}
        .field{display:flex;align-items:center;height:36px;padding:0 8px;border:1px solid var(--line);border-radius:8px;background:var(--card)}
        .field:focus-within{border-color:var(--acc);box-shadow:0 0 0 3px rgba(31,111,235,.12)}
        .field input{flex:1;min-width:0;border:0;outline:0;background:transparent;font-weight:600;text-align:right;font-variant-numeric:tabular-nums}
        .field small{margin-left:4px;font-size:12px;color:var(--mut)}
        .rotrow{display:grid;grid-template-columns:52px 40px minmax(0,1fr) 40px 52px;gap:6px}
        .rotrow .btn{padding:0;font-size:12px}
        .xyz{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
        .xyz label{display:flex;flex-direction:column;gap:4px}
        .ax{font-size:12px;font-weight:650}
        .ax.x{color:#d93025}.ax.y{color:#1e8e3e}.ax.z{color:var(--acc)}
        .live{display:flex;align-items:center;gap:5px;font-size:12px;color:var(--accd)}
        .pulse{width:7px;height:7px;border-radius:4px;background:var(--acc);flex:none;animation:pu 1.6s ease-in-out infinite}
        @keyframes pu{50%{opacity:.35}}
        .spin{width:14px;height:14px;border:2px solid var(--acc);border-right-color:transparent;border-radius:50%;animation:sp .8s linear infinite;flex:none}
        @keyframes sp{to{transform:rotate(360deg)}}
        .schema{display:flex;flex-direction:column;padding:14px;border:1px solid var(--line);border-radius:12px;background:var(--soft)}
        .node{display:flex;align-items:center;gap:8px;height:38px;padding:0 12px;border:1px solid var(--line);border-radius:8px;background:var(--card);width:200px}
        .node.ref{border-color:var(--mut)}
        .node .name{flex:1}
        .conn{display:flex;align-items:center;gap:10px;min-height:42px}
        .stem{width:100px;display:flex;justify-content:center;flex:none}
        .stem i{display:block;width:2px;height:42px;background:var(--line)}
        .gapc{height:12px}
        .st{width:84px;text-align:right;font-size:12px;font-weight:600;flex:none}
        .st.ok{color:var(--ok)}.st.warn{color:var(--warn)}.st.info{color:var(--mut)}
        .numv{font-weight:600;font-variant-numeric:tabular-nums}
        footer{padding:10px 18px 14px;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:8px}
        #toast{font-size:12px;color:var(--mut);text-align:center;min-height:16px}
        .foot{display:grid;gap:8px}
        svg{flex:none}
      </style>
      </head>
      <body>
      <header>
        <span class="logo"><svg width="28" height="28" viewBox="0 0 64 64" aria-hidden="true"><path d="M32 30 52 40 32 50 12 40Z" fill="#86efac"/><path d="M12 40 32 50v7L12 47Z" fill="#16a34a"/><path d="M32 50 52 40v7L32 57Z" fill="#118a3c"/><path d="M21 45.2 26 47.7V54l-5-2.5Z" fill="#fff"/><path d="M32 21 52 31 32 41 12 31Z" fill="#fde68a"/><path d="M12 31 32 41v7L12 38Z" fill="#f59e0b"/><path d="M32 41 52 31v7L32 48Z" fill="#d48806"/><path d="M32 12 52 22 32 32 12 22Z" fill="#ddd6fe"/><path d="M12 22 32 32v7L12 29Z" fill="#7c3aed"/><path d="M32 32 52 22v7L32 39Z" fill="#6527c9"/><path d="M32 3 52 13 32 23 12 13Z" fill="#bcd5ff"/><path d="M12 13 32 23v7L12 20Z" fill="#1f6feb"/><path d="M32 23 52 13v7L32 30Z" fill="#174ea6"/></svg></span>
        <div class="hdtxt"><div class="title">OC<sup>3</sup> <em>Logements</em></div><div class="sub">Assemblage scans · <span id="modelName"></span></div></div>
        <button type="button" class="iconbtn" data-cmd="help" aria-label="Aide" title="Mode d'emploi" id="helpBtn"></button>
      </header>
      <nav aria-label="Étapes">
        <button type="button" data-cmd="tab" data-tab="import" style="--c:#22c55e"><span class="num" id="n-import"><span>1</span></span>Importer</button>
        <button type="button" data-cmd="tab" data-tab="relier" style="--c:#fbbf24"><span class="num" id="n-relier"><span>2</span></span>Relier</button>
        <button type="button" data-cmd="tab" data-tab="ajuster" style="--c:#a78bfa"><span class="num" id="n-ajuster"><span>3</span></span>Ajuster</button>
        <button type="button" data-cmd="tab" data-tab="controle" style="--c:#60a5fa"><span class="num" id="n-controle"><span>4</span></span>Contrôler</button>
        <button type="button" data-cmd="tab" data-tab="envoyer" style="--c:#f8fafc"><span class="num" id="n-envoyer"><span>5</span></span>Envoyer</button>
      </nav>
      <main>
        <div class="pane" id="p-import">
          <section>
            <div class="lbl">Dossier</div>
            <div class="row">
              <div class="pathbox" id="dirBox"><span id="dirIcon"></span><span id="dirText">Aucun dossier choisi</span></div>
              <button type="button" class="btn" data-cmd="pick_folder">Choisir…</button>
            </div>
            <select class="sm wide" id="recent" data-change="open_folder" aria-label="Dossiers récents"></select>
            <label class="check"><input type="checkbox" id="recursive" data-change="recursive"> Inclure les sous-dossiers</label>
          </section>
          <section>
            <div class="row between"><div class="lbl" id="filesLbl">Fichiers</div><button type="button" class="link" id="toggleAll" data-cmd="toggleAll">Tout décocher</button></div>
            <div id="files"></div>
          </section>
          <section>
            <div class="lbl">Placement</div>
            <div id="placementSeg"></div>
            <div class="hint" id="placementHint"></div>
          </section>
          <section>
            <div class="lbl">Options</div>
            <div class="opts">
              <label class="opt"><span class="ot"><b>Redresser automatiquement</b><span class="meta">Remet le sol de chaque scan à l'horizontale</span></span><input type="checkbox" id="opt_straighten" data-change="opt" data-a='{"k":"straighten"}'></label>
              <label class="opt"><span class="ot"><b>Une balise par niveau</b><span class="meta">Afficher ou masquer un étage d'un clic</span></span><input type="checkbox" id="opt_tags" data-change="opt" data-a='{"k":"tags"}'></label>
              <label class="opt"><span class="ot"><b>Verrouiller le bloc de référence</b><span class="meta">Il ne pourra pas bouger par erreur</span></span><input type="checkbox" id="opt_lock" data-change="opt" data-a='{"k":"lock"}'></label>
            </div>
          </section>
          <section>
            <div class="row between"><div class="lbl" id="blocksLbl">Blocs du modèle</div><button type="button" class="link" data-cmd="add_selection">+ Ajouter la sélection</button></div>
            <div id="blocks"></div>
          </section>
        </div>

        <div class="pane" id="p-relier">
          <section>
            <div class="lbl">Liaison</div>
            <div class="row" style="align-items:stretch">
              <div class="grow col6">
                <label class="pick"><span class="pl">Fixe</span><span class="dot" id="relFixedDot"></span><select id="relFixed" data-change="rel_set" data-a='{"k":"fixed"}' aria-label="Bloc fixe"></select></label>
                <label class="pick acc"><span class="pl">À placer</span><span class="dot" id="relMovingDot"></span><select id="relMoving" data-change="rel_set" data-a='{"k":"moving"}' aria-label="Bloc à placer"></select></label>
              </div>
              <button type="button" class="iconbtn tall" id="relSwap" data-cmd="rel_swap" aria-label="Inverser fixe et à placer" title="Inverser"></button>
            </div>
          </section>
          <section>
            <div class="lbl">Méthode</div>
            <div class="cards" id="relMethods"></div>
          </section>
          <section class="opts" id="relOpts"></section>
          <div id="relAction"></div>
        </div>

        <div class="pane" id="p-ajuster">
          <div id="adjBlock"></div>
          <div class="note" id="adjPicking" style="display:none"></div>
          <section>
            <div class="lbl">Rotation</div>
            <div id="adjPlane"></div>
            <div class="rotrow">
              <button type="button" class="btn" data-cmd="adjRotate" data-a='{"v":-90}'>−90°</button>
              <button type="button" class="btn" data-cmd="adjStep" data-a='{"sign":-1}' aria-label="Tourner d'un pas en arrière">−</button>
              <label class="field"><span class="sr">Angle à appliquer</span><input id="angle" type="text" value="0" inputmode="decimal"><small>°</small></label>
              <button type="button" class="btn" data-cmd="adjStep" data-a='{"sign":1}' aria-label="Tourner d'un pas en avant">+</button>
              <button type="button" class="btn" data-cmd="adjRotate" data-a='{"v":90}'>+90°</button>
            </div>
            <div class="row between"><span class="meta">Tape un angle puis Entrée</span><button type="button" class="link" data-cmd="adjRotate">Tourner</button></div>
            <div class="row between"><span class="meta">Pas</span><div class="w180" id="adjStepRot"></div></div>
            <div class="row between"><span class="meta">Pivot</span>
              <select class="sm w180" id="adjPivot" data-change="adj_set" data-a='{"k":"pivot"}' aria-label="Pivot">
                <option value="center">Centre du bloc</option><option value="point">Point cliqué…</option><option value="origin">Origine du modèle</option>
              </select>
            </div>
            <div class="meta right" id="adjPivotNote"></div>
          </section>
          <section>
            <div class="row between"><div class="lbl">Déplacement</div><div class="w180" id="adjMode"></div></div>
            <div class="xyz">
              <label><span class="ax x">X</span><span class="field"><input id="mx" type="text" value="0" inputmode="decimal"><small>cm</small></span></label>
              <label><span class="ax y">Y</span><span class="field"><input id="my" type="text" value="0" inputmode="decimal"><small>cm</small></span></label>
              <label><span class="ax z">Z</span><span class="field"><input id="mz" type="text" value="0" inputmode="decimal"><small>cm</small></span></label>
            </div>
            <div id="adjRef"></div>
            <button type="button" class="btn wide" id="moveBtn" data-cmd="adjMove">Déplacer</button>
            <div class="row between"><span class="meta">Pas des flèches</span><div class="w180" id="adjStepMove"></div></div>
          </section>
          <section>
            <div class="lbl">Vue</div>
            <div class="grid3">
              <button type="button" class="btn" id="planBtn" data-cmd="cut_plan">Coupe en plan</button>
              <button type="button" class="btn" id="vertBtn" data-cmd="cut_vertical">Coupe verticale</button>
              <button type="button" class="btn" id="xrayBtn" data-cmd="xray">Transparence</button>
            </div>
            <div class="row" id="cutLinks" style="gap:14px"><button type="button" class="link" data-cmd="cut_flip">Inverser la coupe</button><button type="button" class="link" data-cmd="cut_clear">Retirer la coupe</button></div>
            <div class="hint">Flèches : X / Y · Pg↑ / Pg↓ : Z · Maj + ← / → : tourner · Ctrl+Z : dernier réglage · Entrée : valider</div>
          </section>
        </div>

        <div class="pane" id="p-controle">
          <section>
            <div class="lbl">Schéma des liaisons</div>
            <div id="schema"></div>
          </section>
          <section>
            <div class="row between"><div class="lbl">Contrôles automatiques</div><button type="button" class="link" data-cmd="ctl_refresh">Recalculer</button></div>
            <div id="checks"></div>
          </section>
        </div>

        <div class="pane" id="p-envoyer">
          <section>
            <div class="lbl">Site OC³ Logements</div>
            <label class="col">Adresse du site<input class="txt" id="envUrl" data-change="env_set" data-a='{"k":"url"}' spellcheck="false"></label>
            <label class="col">Clé d’accès<input class="txt" type="password" id="envCle" data-change="env_set" data-a='{"k":"cle"}' autocomplete="off" spellcheck="false"></label>
            <div class="meta">Sur le site : Mon compte → Clés d’accès → Créer une clé, puis la coller ici (une seule fois).</div>
            <div class="row between"><span class="meta" id="envMoi"></span><button type="button" class="link" data-cmd="env_test">Tester la connexion</button></div>
          </section>
          <section>
            <div class="lbl">Logement</div>
            <div id="envCible"></div>
            <label class="col" id="envBatBox">Bâtiment<select class="txt" id="envBat" data-change="env_set" data-a='{"k":"bat"}'></select></label>
            <label class="col" id="envTypeBox">Type de bâtiment<select class="txt" id="envType" data-change="env_set" data-a='{"k":"type_bat"}'><option value="maison">Maison</option><option value="immeuble">Immeuble</option></select></label>
            <div class="meta" id="envCibleNote"></div>
            <div class="meta" id="envNiv"></div>
          </section>
          <section>
            <div class="lbl">Scan à envoyer (GLB)</div>
            <div id="envFichier"></div>
            <div class="grid2"><button type="button" class="btn" data-cmd="env_export">Exporter le modèle</button><button type="button" class="btn" data-cmd="env_choose">Choisir un fichier…</button></div>
            <details class="envdet" id="envDet"><summary>Allègement automatique des gros fichiers</summary>
              <label class="col">Dossier « tools » du projet OC³<input class="txt" id="envOutil" data-change="env_set" data-a='{"k":"outil"}' placeholder="C:\…\PRD site\tools" spellcheck="false"></label>
              <div class="row between"><span class="meta">Coller le chemin puis Entrée. Node.js requis sur ce PC.</span><span id="envOutilEtat"></span></div>
              <div class="meta">Au-delà de 24 Mo, le scan est allégé avec optimiser_scan.mjs (fichier « _web.glb » créé à côté).</div>
            </details>
          </section>
          <section>
            <div class="lbl">Documents</div>
            <label class="opt"><span class="ot"><b>Joindre le fichier SketchUp (.skp)</b><span class="meta" id="envSkpInfo"></span></span><input type="checkbox" id="envSkp" data-change="env_set" data-a='{"k":"skp"}'></label>
          </section>
        </div>
      </main>
      <footer>
        <div id="toast" role="status"></div>
        <div class="foot" id="foot"></div>
      </footer>
      <script>
      var S = null, TAB = 'import', checks = {}, lastDir = null, lastRefSeq = -1, lastMode = null;
      var P = {
        help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14"/><path d="M12 17h.01"/>',
        folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
        eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
        eyeoff: '<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.9"/><path d="M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/>',
        lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
        unlock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>',
        star: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>',
        x: '<path d="M6 6l12 12M18 6L6 18"/>',
        swap: '<path d="M8 4v16M4 8l4-4 4 4"/><path d="M16 20V4M12 16l4 4 4-4"/>',
        target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
        points: '<circle cx="6" cy="17" r="2.5"/><circle cx="18" cy="7" r="2.5"/><path d="M8 15.5l8-7" stroke-dasharray="2 3"/>',
        planes: '<path d="M4 8l8-4 8 4-8 4z"/><path d="M4 14l8 4 8-4"/>',
        stairs: '<path d="M4 20h4v-4h4v-4h4V8h4"/>',
        check: '<path d="M5 12l5 5 9-10"/>',
        warn: '<path d="M12 8v5"/><path d="M12 17h.01"/><path d="M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
        undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'
      };
      var HOW = {
        auto: "Clique un point bien reconnaissable (angle de mur, tableau de porte…) sur le bloc à placer, puis le même point sur le bloc fixe. Le calcul cherche l'orientation et affine sur la zone commune.",
        points: "Clique des paires : un point sur le bloc à placer, puis le même sur le bloc fixe. 2 à 4 paires bien écartées, puis Entrée.",
        surfaces: "Clique une surface sur le bloc à placer, puis la surface correspondante sur le bloc fixe (mur + mur, sol + sol…). Plusieurs paires possibles, puis Entrée.",
        stair: "Clique une marche (nez de marche ou palier) sur le bloc à placer, puis la même marche sur le bloc fixe. Le calcul se fait sur la zone de l'escalier."
      };
      function $(id){ return document.getElementById(id); }
      function svg(p, s, w){ s = s || 16; return '<svg aria-hidden="true" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 2) + '" stroke-linecap="round" stroke-linejoin="round">' + p + '</svg>'; }
      function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
      function A(o){ return esc(JSON.stringify(o)); }
      function send(c, d){ try { sketchup.cmd(c, JSON.stringify(d || {})); } catch (e) {} }
      function num(v){ var x = parseFloat(String(v == null ? '' : v).replace(/\s/g, '').replace(',', '.')); return isNaN(x) ? 0 : x; }
      function fnum(v){ return String(v).replace('.', ','); }
      function merge(a, b){ var o = {}, k; for (k in a) o[k] = a[k]; for (k in b) o[k] = b[k]; return o; }
      function seg(cmd, base, opts, cur, cls, dis){
        return '<div class="seg ' + (cls || '') + '" style="grid-template-columns:repeat(' + opts.length + ',minmax(0,1fr))">' + opts.map(function(o){
          return '<button type="button" class="' + (String(o[0]) === String(cur) ? 'on' : '') + '" data-cmd="' + cmd + '" data-a="' + A(merge(base, {v: o[0]})) + '"' + (dis ? ' disabled' : '') + '>' + esc(o[1]) + (o[2] ? '<small>' + esc(o[2]) + '</small>' : '') + '</button>';
        }).join('') + '</div>';
      }
      function chip(st, label){ return '<span class="chip ' + st + '">' + svg(st === 'ok' ? P.check : P.warn, 11, 3) + esc(label) + '</span>'; }
      function metric(label, value){ return '<div class="metric"><span>' + esc(label) + '</span><b>' + esc(value) + '</b></div>'; }
      function blockById(id){ for (var i = 0; i < S.blocks.length; i++) if (S.blocks[i].id === id) return S.blocks[i]; return null; }
      function blockOptions(cur){ return S.blocks.map(function(b){ return '<option value="' + esc(b.id) + '"' + (b.id === cur ? ' selected' : '') + '>' + esc(b.name) + (b.level ? ' · ' + esc(b.level) : '') + '</option>'; }).join(''); }
      function levelOptions(cur){ return S.levels.map(function(l){ return '<option value="' + esc(l) + '"' + (l === (cur || '') ? ' selected' : '') + '>' + (l ? esc(l) : '—') + '</option>'; }).join(''); }
      function fileChecked(rel){ return checks[rel] !== false; }

      var local = {
        tab: function(d, el){ TAB = el.getAttribute('data-tab'); send('tab', {tab: TAB}); render(); },
        toggleAll: function(){
          var all = S.imp.files.every(function(f){ return fileChecked(f.rel); });
          S.imp.files.forEach(function(f){ checks[f.rel] = !all; });
          renderImport(); renderFooter();
        },
        importGo: function(){
          var files = S.imp.files.filter(function(f){ return fileChecked(f.rel); }).map(function(f){ return f.rel; });
          $('toast').textContent = 'Import en cours…';
          send('import', {files: files});
        },
        adjRotate: function(d){ var a = (d && d.v != null) ? d.v : num($('angle').value); send('adj_rotate', {angle: a}); },
        adjStep: function(d){ send('adj_rotate', {angle: d.sign * S.adj.step_rot}); },
        adjMove: function(){ send(S.adj.mode === 'abs' ? 'adj_place' : 'adj_move', {x: num($('mx').value), y: num($('my').value), z: num($('mz').value)}); }
      };

      document.addEventListener('click', function(e){
        var el = e.target.closest ? e.target.closest('[data-cmd]') : null;
        if (!el || el.disabled) return;
        var c = el.getAttribute('data-cmd'), a = el.getAttribute('data-a'), d = a ? JSON.parse(a) : {};
        if (local[c]) local[c](d, el); else send(c, d);
      });
      document.addEventListener('change', function(e){
        var el = e.target, c = el.getAttribute('data-change');
        if (!c) return;
        var a = el.getAttribute('data-a'), d = a ? JSON.parse(a) : {};
        if (el.type === 'checkbox') d.on = el.checked; else d.v = el.value;
        if (c === 'fileCheck') { checks[d.rel] = el.checked; renderImport(); renderFooter(); return; }
        send(c, d);
      });
      document.addEventListener('keydown', function(e){
        if (!S || TAB !== 'ajuster') return;
        var t = e.target.tagName;
        if (t === 'INPUT' || t === 'SELECT' || t === 'TEXTAREA') {
          if (e.key === 'Enter' && e.target.id === 'angle') { local.adjRotate({}); e.preventDefault(); }
          else if (e.key === 'Enter' && /^m[xyz]$/.test(e.target.id)) { local.adjMove(); e.preventDefault(); }
          return;
        }
        if (e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { send('adj_nudge_rot', {sign: e.key === 'ArrowLeft' ? 1 : -1}); e.preventDefault(); return; }
        var map = {ArrowLeft: ['x', -1], ArrowRight: ['x', 1], ArrowUp: ['y', 1], ArrowDown: ['y', -1], PageUp: ['z', 1], PageDown: ['z', -1]};
        var m = map[e.key];
        if (m) { send('adj_nudge', {axis: m[0], sign: m[1]}); e.preventDefault(); return; }
        if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) { send('adj_undo'); e.preventDefault(); return; }
        if (e.key === 'Enter') { send('adj_validate'); e.preventDefault(); }
      });

      function setState(s){ S = s; if (s.tab) TAB = s.tab; render(); }

      function render(){
        if (!S) return;
        $('modelName').textContent = S.model;
        ['import', 'relier', 'ajuster', 'controle', 'envoyer'].forEach(function(t, i){
          var on = TAB === t;
          var done = S.done[t] && !on;
          document.querySelector('nav [data-tab="' + t + '"]').className = on ? 'on' : (done ? 'done' : '');
          $('p-' + t).className = 'pane' + (on ? ' on' : '');
          var n = $('n-' + t);
          n.className = 'num' + (done ? ' done' : '');
          n.innerHTML = '<span>' + (done ? svg(P.check, 11, 3.6) : String(i + 1)) + '</span>';
        });
        // filet des sections : couleur de l'étape en cours (couleurs du logo)
        document.querySelector('main').style.setProperty('--c2', {import: '#16a34a', relier: '#f59e0b', ajuster: '#7c3aed', controle: '#1f6feb', envoyer: 'var(--fg)'}[TAB]);
        renderImport(); renderRelier(); renderAjuster(); renderControle(); renderEnvoyer(); renderFooter();
        $('toast').textContent = S.status || '';
      }

      function renderImport(){
        var im = S.imp;
        if (im.dir !== lastDir) { checks = {}; lastDir = im.dir; }
        $('dirText').textContent = im.dir || 'Aucun dossier choisi';
        $('dirBox').title = im.dir || '';
        $('recent').innerHTML = '<option value="">Dossiers récents…</option>' + im.recent.map(function(d){ return '<option value="' + esc(d) + '">' + esc(d) + '</option>'; }).join('');
        $('recent').style.display = im.recent.length ? '' : 'none';
        $('recursive').checked = !!im.recursive;
        var nf = im.files.length;
        $('filesLbl').textContent = im.dir ? ('Fichiers · ' + nf + ' trouvé' + (nf > 1 ? 's' : '')) : 'Fichiers';
        var all = nf && im.files.every(function(f){ return fileChecked(f.rel); });
        $('toggleAll').textContent = all ? 'Tout décocher' : 'Tout cocher';
        $('toggleAll').style.visibility = nf ? 'visible' : 'hidden';
        var h;
        if (!im.dir) h = '<div class="empty">Choisis un dossier pour lister ses fichiers .skp</div>';
        else if (!nf) h = '<div class="empty">Aucun fichier .skp ici' + (im.recursive ? '' : ' — essaie « Inclure les sous-dossiers »') + '</div>';
        else h = '<div class="list">' + im.files.map(function(f){
          return '<div class="item"><input type="checkbox" aria-label="Importer ' + esc(f.rel) + '" data-change="fileCheck" data-a="' + A({rel: f.rel}) + '"' + (fileChecked(f.rel) ? ' checked' : '') + '>' +
            '<div class="grow"><div class="name" title="' + esc(f.rel) + '">' + esc(f.rel) + '</div><div class="meta">' + esc(f.size) + '</div></div>' +
            '<label class="meta row" style="gap:4px">Niveau <select class="sm" data-change="file_level" data-a="' + A({rel: f.rel}) + '">' + levelOptions(im.levels[f.rel]) + '</select></label></div>';
        }).join('') + '</div>';
        $('files').innerHTML = h;
        $('placementSeg').innerHTML = seg('placement', {}, [['origin', "Repère d'origine"], ['grid', 'Côte à côte']], im.placement);
        $('placementHint').textContent = im.placement === 'grid'
          ? 'Les scans sont posés côte à côte à droite du modèle, prêts à être reliés.'
          : 'Chaque scan garde les coordonnées de son fichier. S’ils se superposent, choisis « Côte à côte ».';
        ['straighten', 'tags', 'lock'].forEach(function(k){ $('opt_' + k).checked = !!im.opts[k]; });
        var bl = S.blocks;
        $('blocksLbl').textContent = 'Blocs du modèle · ' + bl.length;
        $('blocks').innerHTML = bl.length ? '<div class="list">' + bl.map(function(b){
          var a = A({id: b.id});
          return '<div class="item"><span class="bar" style="background:' + b.color + '"></span>' +
            '<div class="grow"><button type="button" class="plain name" title="Sélectionner et zoomer" data-cmd="block_select" data-a="' + a + '">' + esc(b.name) + '</button>' +
            '<div class="meta">' + (b.ref ? '<span class="badge">Référence</span>' : (b.linked ? 'Relié' : '<span style="color:var(--warn)">Non relié</span>')) + '</div></div>' +
            '<select class="sm" aria-label="Niveau de ' + esc(b.name) + '" data-change="block_level" data-a="' + a + '">' + levelOptions(b.level) + '</select>' +
            '<button type="button" class="iconbtn sm' + (b.ref ? ' on' : '') + '" title="Bloc de référence" aria-label="Définir comme référence" data-cmd="block_ref" data-a="' + a + '">' + svg(P.star, 14) + '</button>' +
            '<button type="button" class="iconbtn sm" title="' + (b.hidden ? 'Afficher' : 'Masquer') + '" aria-label="' + (b.hidden ? 'Afficher' : 'Masquer') + '" data-cmd="block_hide" data-a="' + a + '">' + svg(b.hidden ? P.eyeoff : P.eye, 14) + '</button>' +
            '<button type="button" class="iconbtn sm' + (b.locked ? ' on' : '') + '" title="' + (b.locked ? 'Déverrouiller' : 'Verrouiller') + '" aria-label="' + (b.locked ? 'Déverrouiller' : 'Verrouiller') + '" data-cmd="block_lock" data-a="' + a + '">' + svg(b.locked ? P.lock : P.unlock, 14) + '</button>' +
            '<button type="button" class="iconbtn sm" title="Retirer de l’assemblage" aria-label="Retirer de l’assemblage" data-cmd="block_remove" data-a="' + a + '">' + svg(P.x, 14) + '</button></div>';
        }).join('') + '</div>' : '<div class="empty">Aucun bloc pour l’instant : importe des scans ou ajoute une sélection.</div>';
      }

      function renderRelier(){
        var r = S.rel, busy = r.phase !== 'idle';
        $('relFixed').innerHTML = blockOptions(r.fixed);
        $('relMoving').innerHTML = blockOptions(r.moving);
        $('relFixed').disabled = busy; $('relMoving').disabled = busy; $('relSwap').disabled = busy;
        var fb = blockById(r.fixed), mb = blockById(r.moving);
        $('relFixedDot').style.background = fb ? fb.color : 'transparent';
        $('relMovingDot').style.background = mb ? mb.color : 'transparent';
        var M = [['auto', 'Automatique', '1 point, le reste auto', P.target], ['points', 'Par points', 'Paires de points cliquées', P.points],
                 ['surfaces', 'Par surfaces', 'Mur, sol, plafond, dalle', P.planes], ['stair', 'Par escalier', 'Marches, palier, trémie', P.stairs]];
        $('relMethods').innerHTML = M.map(function(m){
          return '<button type="button" class="card' + (r.method === m[0] ? ' on' : '') + '" data-cmd="rel_set" data-a="' + A({k: 'method', v: m[0]}) + '"' + (busy && r.method !== m[0] ? ' disabled' : '') + '><b>' + svg(m[3], 16) + esc(m[1]) + '</b><span>' + esc(m[2]) + '</span></button>';
        }).join('');
        var dis = busy ? ' disabled' : '';
        var o = '<label class="opt"><span class="ot"><b>Niveau verrouillé</b><span class="meta">Rotation uniquement autour de la verticale</span></span><input type="checkbox" data-change="rel_set" data-a="' + A({k: 'level'}) + '"' + (r.level ? ' checked' : '') + dis + '></label>';
        if (r.method === 'auto' || r.method === 'stair') {
          o += '<div class="opt"><span class="ot"><b>Zone commune</b><span class="meta">Rayon autour des points cliqués</span></span><select class="sm" aria-label="Rayon de la zone commune" data-change="rel_set" data-a="' + A({k: 'radius'}) + '"' + dis + '>' +
            [1, 1.5, 2, 3, 5, 8].map(function(v){ return '<option value="' + v + '"' + (+r.radius === v ? ' selected' : '') + '>' + fnum(v) + ' m</option>'; }).join('') + '</select></div>';
          o += '<div class="opt"><span class="ot"><b>Orientation de départ</b><span class="meta">' + (r.orient === 'close' ? 'Recherche ±20° autour de l’actuelle' : 'Recherche sur 360°') + '</span></span><div style="width:170px;flex:none">' +
            seg('rel_set', {k: 'orient'}, [['unknown', 'Inconnue'], ['close', 'Déjà proche']], r.orient, 'sm', busy) + '</div></div>';
        } else if (r.method === 'surfaces') {
          o += '<div class="opt"><span class="ot"><b>Écart entre les surfaces</b><span class="meta">0 = même plan, sinon épaisseur du mur ou de la dalle</span></span><label class="field" style="width:92px;height:32px;flex:none"><span class="sr">Écart en cm</span><input type="text" inputmode="decimal" value="' + esc(fnum(r.thick)) + '" data-change="rel_set" data-a="' + A({k: 'thick'}) + '"' + dis + '><small>cm</small></label></div>';
        }
        $('relOpts').innerHTML = o;
        var a = '';
        if (r.phase === 'idle') {
          a = S.blocks.length < 2 ? '<div class="note">Il faut au moins deux blocs : importe des scans dans l’onglet Importer.</div>'
            : '<div class="note">' + esc(HOW[r.method]) + '<br><br>Astuce : si les blocs se superposent, masque-en un avec l’œil (onglet Importer) le temps de cliquer.</div>';
        } else if (r.phase === 'picking') {
          a = '<div class="box"><div class="row" style="gap:7px;font-weight:600">' + svg(P.target, 16) + 'À toi de cliquer dans le modèle</div><div>' + esc(r.prompt) + '</div>' +
            '<div class="meta">' + (r.repeat ? (r.pairs + ' paire' + (r.pairs > 1 ? 's' : '') + ' · Entrée pour calculer · ') : '') + 'Retour arrière : annuler le point · Échap : arrêter</div></div>';
        } else if (r.phase === 'computing') {
          a = '<div class="box"><div class="row" style="gap:8px;font-weight:600"><span class="spin"></span>Calcul en cours…</div><div class="meta">SketchUp peut se figer quelques secondes.</div></div>';
        } else if (r.phase === 'preview' && r.result) {
          var x = r.result;
          a = '<div class="box"><div class="row between"><span class="row" style="gap:7px;font-weight:600">' + svg(P.eye, 16) + 'Aperçu</span><div style="width:130px">' + seg('compare', {}, [['before', 'Avant'], ['after', 'Après']], S.compare, 'sm') + '</div></div>' +
            '<div class="row" style="flex-wrap:wrap">' + chip(x.quality, x.quality_label) + '<span class="meta">Rien n’est appliqué avant « Valider »</span></div>' +
            '<div class="metrics">' + metric('Écart moyen', x.rms) + metric('Rotation', x.rot) + metric('Hauteur', x.dz) + '</div>' +
            (x.extra ? '<div class="meta">' + esc(x.extra) + '</div>' : '') +
            '<div class="grid2"><button type="button" class="btn' + (S.cut === 'plan' ? ' on' : '') + '" data-cmd="cut_plan">Coupe en plan</button><button type="button" class="btn' + (S.cut === 'vertical' ? ' on' : '') + '" data-cmd="cut_vertical">Coupe verticale</button></div>' +
            '<div class="row" style="gap:14px;flex-wrap:wrap">' +
            (r.method === 'surfaces' ? '<button type="button" class="link" data-cmd="rel_flip">Inverser le côté des surfaces</button>' : '') +
            (S.cut ? '<button type="button" class="link" data-cmd="cut_flip">Inverser la coupe</button><button type="button" class="link" data-cmd="cut_clear">Retirer la coupe</button>' : '') +
            '</div></div>';
        }
        $('relAction').innerHTML = a;
      }

      function renderAjuster(){
        var j = S.adj, b = blockById(j.block), h;
        if (j.session) {
          h = '<div class="box tight"><div class="row"><span class="bar" style="background:' + (b ? b.color : '#999') + ';height:30px"></span><div class="grow"><div class="name">' + esc(b ? b.name : '') + '</div><div class="live"><span class="pulse"></span>Aperçu en direct · non appliqué</div></div><div style="width:120px;flex:none">' +
            seg('compare', {}, [['before', 'Avant'], ['after', 'Après']], S.compare, 'sm') + '</div></div>' +
            '<div class="row" style="gap:14px;padding-left:18px;flex-wrap:wrap"><button type="button" class="link" data-cmd="adj_undo"' + (j.has_undo ? '' : ' disabled') + '>' + svg(P.undo, 13, 2.2) + 'Dernier réglage</button>' +
            '<button type="button" class="link" data-cmd="adj_revert">' + (j.source === 'relier' ? 'Revenir à la position proposée' : 'Revenir au départ') + '</button>' +
            '<button type="button" class="link" data-cmd="adj_import">Position d’import</button></div>' +
            '<div class="meta" style="padding-left:18px">' + esc(j.delta) + '</div></div>';
        } else {
          h = '<div class="list"><div class="item"><span class="bar" style="background:' + (b ? b.color : 'var(--line)') + '"></span><div class="grow"><select class="sm wide" aria-label="Bloc à ajuster" data-change="adj_set" data-a="' + A({k: 'block'}) + '"><option value="">Choisis un bloc…</option>' + blockOptions(j.block) + '</select>' +
            '<div class="meta" style="margin-top:3px">Chaque réglage s’affiche en aperçu avant validation</div></div><button type="button" class="link" data-cmd="adj_from_selection">Sélection</button></div></div>';
        }
        $('adjBlock').innerHTML = h;
        $('adjPicking').style.display = j.picking ? '' : 'none';
        $('adjPicking').textContent = j.picking ? (j.picking + ' — Échap pour annuler') : '';
        $('adjPlane').innerHTML = seg('adj_set', {k: 'plane'}, [['xy', 'XY', 'autour de Z'], ['yz', 'YZ', 'autour de X'], ['xz', 'XZ', 'autour de Y']], j.plane, 'tall');
        $('adjStepRot').innerHTML = seg('adj_set', {k: 'step_rot'}, [[0.1, '0,1°'], [1, '1°'], [5, '5°']], j.step_rot, 'sm');
        $('adjPivot').value = j.pivot;
        $('adjPivotNote').innerHTML = j.pivot === 'point' ? (j.pivot_set ? 'Point de pivot choisi · <button type="button" class="link" data-cmd="adj_pick_pivot">changer</button>' : '<button type="button" class="link" data-cmd="adj_pick_pivot">Choisir le point de pivot…</button>') : '';
        $('adjMode').innerHTML = seg('adj_set', {k: 'mode'}, [['rel', 'Déplacer de'], ['abs', 'Placer à']], j.mode, 'sm');
        $('adjStepMove').innerHTML = seg('adj_set', {k: 'step_move'}, [[0.1, '1 mm'], [1, '1 cm'], [10, '10 cm']], j.step_move, 'sm');
        if (j.mode !== lastMode) {
          if (j.mode === 'rel') { $('mx').value = '0'; $('my').value = '0'; $('mz').value = '0'; }
          lastMode = j.mode;
          if (j.mode === 'abs') lastRefSeq = -1;
        }
        if (j.mode === 'abs' && j.ref && j.ref_seq !== lastRefSeq) {
          $('mx').value = fnum(j.ref.x); $('my').value = fnum(j.ref.y); $('mz').value = fnum(j.ref.z);
          lastRefSeq = j.ref_seq;
        }
        $('adjRef').innerHTML = j.mode === 'abs'
          ? (j.ref_set ? '<div class="meta">Coordonnées cibles du point choisi sur le bloc · <button type="button" class="link" data-cmd="adj_pick_ref">changer de point</button></div>'
                       : '<button type="button" class="btn dashed wide" data-cmd="adj_pick_ref">Choisir le point du bloc à placer…</button>')
          : '';
        $('moveBtn').textContent = j.mode === 'abs' ? 'Placer le point à ces coordonnées' : 'Déplacer';
        $('moveBtn').disabled = j.mode === 'abs' && !j.ref_set;
        $('xrayBtn').className = 'btn' + (S.xray ? ' on' : '');
        $('planBtn').className = 'btn' + (S.cut === 'plan' ? ' on' : '');
        $('vertBtn').className = 'btn' + (S.cut === 'vertical' ? ' on' : '');
        $('cutLinks').style.display = S.cut ? 'flex' : 'none';
      }

      function renderControle(){
        var bl = S.blocks.slice().sort(function(a, b){
          var la = a.li == null ? -999 : a.li, lb = b.li == null ? -999 : b.li;
          return lb - la || (a.name < b.name ? -1 : 1);
        });
        var used = {}, h = '';
        function between(a, b){
          for (var i = 0; i < S.links.length; i++) {
            var l = S.links[i];
            if ((l.fixed === a.id && l.moving === b.id) || (l.fixed === b.id && l.moving === a.id)) return l;
          }
          return null;
        }
        bl.forEach(function(b, i){
          if (i > 0) {
            var l = between(bl[i - 1], b);
            if (l) { used[l.key] = 1; h += '<div class="conn"><div class="stem"><i></i></div><span class="meta">' + esc(l.method_label) + ' · ' + esc(l.rms) + '</span>' + chip(l.quality, l.quality_label) + '</div>'; }
            else h += '<div class="gapc"></div>';
          }
          h += '<div class="node' + (b.ref ? ' ref' : '') + '"><span class="dot" style="background:' + b.color + '"></span><span class="name">' + esc(b.name) + '</span>' + (b.level ? '<span class="meta">' + esc(b.level) + '</span>' : '') + (b.ref ? svg(P.lock, 13) : '') + '</div>';
        });
        var others = S.links.filter(function(l){ return !used[l.key]; });
        if (others.length) h += '<div class="lbl" style="margin-top:14px">Autres liaisons</div>' + others.map(function(l){
          return '<div class="row" style="flex-wrap:wrap;margin-top:6px"><span class="meta">' + esc(l.moving_name) + ' → ' + esc(l.fixed_name) + ' · ' + esc(l.method_label) + ' · ' + esc(l.rms) + '</span>' + chip(l.quality, l.quality_label) + '</div>';
        }).join('');
        var ref = bl.filter(function(b){ return b.ref; })[0];
        if (ref) h += '<div class="meta" style="margin-top:10px">Référence : ' + esc(ref.name) + '</div>';
        $('schema').innerHTML = bl.length ? '<div class="schema">' + h + '</div>' : '<div class="empty">Aucun bloc.</div>';
        var c = S.checks;
        $('checks').innerHTML = c == null ? '<div class="empty">Pas encore calculé.</div>'
          : (c.length ? '<div class="list">' + c.map(function(k){
              return '<div class="item col' + (k.status === 'warn' ? ' warnbg' : '') + '"><div class="row"><span class="grow">' + esc(k.label) + '</span><span class="numv">' + esc(k.value) + '</span><span class="st ' + k.status + '">' + esc(k.text) + '</span></div>' + (k.hint ? '<div class="meta">' + esc(k.hint) + '</div>' : '') + '</div>';
            }).join('') + '</div>' : '<div class="empty">Rien à signaler.</div>');
      }


      function mo(o){ return String((o / 1048576).toFixed(1)).replace('.', ',') + ' Mo'; }
      function renderEnvoyer(){
        var e = S.env; if (!e) return;
        var actif = document.activeElement;
        if (actif !== $('envUrl')) $('envUrl').value = e.url || '';
        if (actif !== $('envCle')) { $('envCle').value = ''; $('envCle').placeholder = e.cle_ok ? 'Clé enregistrée : ' + e.cle_apercu : 'oc3_…'; }
        if (actif !== $('envOutil')) $('envOutil').value = e.outil || '';
        $('envMoi').innerHTML = e.moi ? '<span class="st ok">' + svg(P.check, 11, 3) + ' ' + esc(e.moi.email) + '</span>' : (e.cle_ok ? 'Connexion non vérifiée' : 'Aucune clé enregistrée');
        var o = '<option value="">' + (e.bats ? 'Choisir ensuite dans le formulaire du site' : (e.moi ? 'Chargement des bâtiments…' : 'Tester d’abord la connexion')) + '</option>';
        if (e.bats) o += e.bats.map(function(b){ return '<option value="' + esc(b.id) + '"' + (b.id === e.bat ? ' selected' : '') + '>' + esc(b.nom) + '</option>'; }).join('');
        $('envBat').innerHTML = o;
        var neuf = e.cible === 'nouveau';
        $('envCible').innerHTML = seg('env_set', {k: 'cible'}, [['existant', 'Bâtiment existant'], ['nouveau', 'Nouveau bâtiment']], e.cible);
        $('envBatBox').style.display = neuf ? 'none' : '';
        $('envTypeBox').style.display = neuf ? '' : 'none';
        if (actif !== $('envType')) $('envType').value = e.type_bat;
        $('envCibleNote').textContent = neuf ? 'Maison ou immeuble pas encore sur le site : son adresse se saisit dans le navigateur, puis le formulaire du logement s’ouvre.' : '';
        $('envSkp').checked = !!e.skp;
        $('envSkpInfo').textContent = e.skp_info.texte + (e.skp ? '' : ' · ajouté aux documents du logement si coché');
        $('envNiv').textContent = 'Niveaux des blocs : ' + e.niveaux.texte;
        var f = e.fichier, h;
        if (e.phase === 'export') h = '<div class="live"><span class="spin"></span>Export GLB en cours…</div>';
        else if (e.phase === 'optimisation') h = '<div class="live"><span class="spin"></span>Allègement du scan…</div>';
        else if (f) {
          var lourd = f.taille > e.limite;
          h = '<div class="item col' + (lourd ? ' warnbg' : '') + '"><div class="row"><span class="grow"><b>' + esc(f.nom) + '</b></span><span class="numv">' + mo(f.taille) + '</span></div><div class="meta">' +
            (!lourd ? 'Prêt à envoyer' : e.outil_ok ? 'Trop lourd (24 Mo au plus) : à alléger avant l’envoi' : 'Trop lourd (24 Mo au plus) : indiquer ci-dessous le dossier « tools » du projet, l’allègement démarre tout seul') + '</div>' +
            (lourd && e.outil_ok ? '<button type="button" class="btn wide" data-cmd="env_alleger">Alléger maintenant</button>' : '') + '</div>';
        }
        else h = '<div class="empty">Aucun fichier : exporter le modèle ou choisir un GLB.</div>';
        if (e.lien) h += '<button type="button" class="link" data-cmd="env_open">Rouvrir le formulaire du logement</button>';
        $('envFichier').innerHTML = h;
        if (f && f.taille > e.limite && !e.outil_ok) $('envDet').open = true;
        $('envOutilEtat').innerHTML = e.outil ? (e.outil_ok ? '<span class="st ok">' + svg(P.check, 11, 3) + ' Outil trouvé</span>' : '<span class="st warn">optimiser_scan.mjs introuvable dans ce dossier</span>') : '';
      }

      function B(cmd, label, cls, dis){ return '<button type="button" class="btn big ' + (cls || '') + '" data-cmd="' + cmd + '"' + (dis ? ' disabled' : '') + '>' + esc(label) + '</button>'; }

      function renderFooter(){
        var f = [], r = S.rel;
        if (TAB === 'import') {
          var n = S.imp.files.filter(function(x){ return fileChecked(x.rel); }).length;
          f.push(B('importGo', n ? ('Importer ' + n + ' fichier' + (n > 1 ? 's' : '')) : 'Importer', 'primary', !n));
        } else if (TAB === 'relier') {
          if (r.phase === 'idle') f.push(B('rel_start', 'Commencer', 'primary', !(S.blocks.length >= 2 && r.fixed && r.moving && r.fixed !== r.moving)));
          else if (r.phase === 'picking') { f.push(B('rel_cancel', 'Annuler')); if (r.repeat) f.push(B('rel_compute', 'Calculer', 'primary', r.pairs < 1)); }
          else if (r.phase === 'computing') f.push(B('noop', 'Calcul…', 'primary', true));
          else { f.push(B('rel_cancel', 'Annuler')); f.push(B('reajuster', 'Réajuster', 'acc')); f.push(B('rel_validate', 'Valider', 'primary')); }
        } else if (TAB === 'ajuster') {
          f.push(B('adj_cancel', 'Annuler', '', !S.adj.session));
          f.push(B('adj_validate', 'Valider la position', 'primary', !S.adj.session));
        } else if (TAB === 'envoyer') {
          var e = S.env, pret = e.moi && e.fichier && e.fichier.taille <= e.limite && e.phase === 'idle' && (!e.skp || e.skp_info.ok);
          f.push(B('env_send', e.phase === 'envoi' ? 'Envoi…' : 'Envoyer au site', 'primary', !pret));
        } else {
          f.push(B('report', 'Rapport'));
          f.push(B('merge', 'Regrouper en un modèle', 'primary', !S.blocks.length));
        }
        var foot = $('foot');
        foot.style.gridTemplateColumns = f.length === 1 ? '1fr' : (f.length === 2 ? '1fr 2fr' : '1fr 1fr 1.35fr');
        foot.innerHTML = f.join('');
      }

      $('helpBtn').innerHTML = svg(P.help, 16);
      $('dirIcon').innerHTML = svg(P.folder, 16);
      $('relSwap').innerHTML = svg(P.swap, 16);
      window.onload = function(){ send('ready'); };
      </script>
      </body>
      </html>
    HTML

    unless file_loaded?(__FILE__)
      UI.menu('Extensions').add_item('Assemblage scans') { Panel.show }
      file_loaded(__FILE__)
    end
  end
end
