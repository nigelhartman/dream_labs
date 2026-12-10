// args: { url: string, skip: boolean, demo?: boolean }
const A: any = args;
const model = pluginSystem.findInterface(Editor.Model.IModel) as Editor.Model.IModel;
const scene: any = model.project.scene;
const root = scene.rootSceneObjects.find((o: any) => o.name === 'SplatLab');
const sc: any = root.children.find((o: any) => o.name === 'SplatDemo').getComponent('ScriptComponent');
const ps: any = root.children.find((o: any) => o.name === 'SplatPatch').getComponent('ScriptComponent');
sc.urls = [A.url, A.url];
sc.demoMode = !!A.demo;
ps.skipSorting = !!A.skip;
return { urls: sc.urls, skip: ps.skipSorting };
