// ExecuteEditorCode body: import cleaned splat plys into Assets/SplatLab/Splats, flipXY=false.
// Delete old copies first via asset-graphql deleteAsset.
// args: { files: string[] (abs paths), assign?: string (asset name to put on SplatLab/SplatStatic) }
const A: any = args;
const model = pluginSystem.findInterface(Editor.Model.IModel) as Editor.Model.IModel;
const am: any = model.project.assetManager;
const scene: any = model.project.scene;
const out: any[] = [];
const files: string[] = (A && A.files) || [];
for (const f of files) {
  const base = f.split('/').pop()!.replace(/\.ply$/, '');
  const t0 = Date.now();
  const res: any = await am.importExternalFileAsync(new Editor.Path(f), new Editor.Path('SplatLab/Splats'), Editor.Model.ResultType.Auto);
  const p: any = res.primary;
  if (p) { p.flipXY = false; }
  out.push({ name: base, ms: Date.now() - t0, type: p ? p.type : null, id: p ? p.id.toString() : null });
}
if (A && A.assign) {
  const root = scene.rootSceneObjects.find((o: any) => o.name === 'SplatLab');
  const h = root.children.find((o: any) => o.name === 'SplatStatic');
  const gs = am.assets.find((a: any) => a.name === A.assign && a.isOfType('GaussianSplattingAsset'));
  h.getComponent('GaussianSplattingVisual').asset = gs;
  out.push({ assigned: A.assign, ok: !!gs });
}
return out;
