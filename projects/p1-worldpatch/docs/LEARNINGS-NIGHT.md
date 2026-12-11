# Night learnings (Lens Studio 5.25, Specs)

- **Custom shader-graph params must be declared in the `.mat` `Properties`**, or `mainPass.<name>` reads back
  `undefined` at runtime and the param stays at 0 (cost: an invisible splat, bisected for ~20 min).
- **Code nodes work in Gaussian Splatting graphs at the Vertex stage**: feed `WorldPosition` and `FinalColor`.
  Per-splat FX (reveal, push, gather) cost one vertex-shader pass, no CPU.
- **Fingertip FX on far content**: use the eye->fingertip ray (cone around it), not fingertip distance. The dream
  sits beyond arm's reach.
- **Diorama = scale the splat holder transform**; the GaussianSplattingVisual scales the Gaussians itself, so it
  stays crisp at 0.1x.
- **GLSL `pow(x, 2.0)` with negative x is undefined** -> garbage fill on some GPUs. Use `x*x`.
- **Editing a `.graphShader` by script**: every code line keeps the 12-space block indent + tab, or the importer
  says "file is not a valid graph" and the material renders as a magenta checkerboard.
- After a shader reimport, the first preview reset can see `mainPass == null`; guard uniform writes.
