// Rebuild the handoff inventory from local UI fixtures and task declarations.
// This reads source only. It does not import backend modules or connect to a DB.
import { readFile, writeFile } from 'node:fs/promises';
globalThis.window = {};
await import('../module-data.js');
await import('../navigation.js');
const aliases = {
 'search-analytics':['gsc-health'], 'sitemap-monitoring':['sitemap-review'],
 'core-web-vitals':['psi-cwv','page-speed-recommendations'],
 'internal-link-audit':['internal-linking-audit'], 'internal-link-remediation':['internal-linking-remediation'],
 'ga4-analytics':['ga4-analysis'], 'blog-post-drafts':['blog-post-draft'],
 'ai-crawler-access':['ai-crawler-audit'], 'ai-discovery-files':['ai-discovery-files-audit'],
 'image-alt-text-audit':['image-alt-audit'], 'ai-citation-setup':['ai-citation-setup-suggestion'],
 'competitor-discovery':['ai-citation-tracking'], 'composite-health':['health-score'],
};
const notes={
 'core-web-vitals':'PSI monitoring and page-speed recommendation artifacts share Page experience. The prototype has a speed finding/fix, not a dedicated page-speed artifact editor; adapt the real artifact into that journey.',
 'competitor-discovery':'Derived view of ai-citation-tracking findings (ai_citation_discovered_competitor), not a separate runnable task.',
 'search-analytics':'UI name differs from gsc-health; gsc-technical-health is the separate indexing/coverage task.',
};
const registry=await readFile(new URL('../../../runner/src/registry.ts',import.meta.url),'utf8');
const modules=[];
for(const m of window.signalModules){
 const group=window.signalNavigationGroups.find(g=>g.items.some(i=>i.modules.includes(m.id)));
 const item=group?.items.find(i=>i.modules.includes(m.id));
 const backend=[];
 for(const taskId of aliases[m.id]||[m.id]){
  const path=`packages/tasks/src/${taskId}/index.ts`;
  const source=await readFile(new URL(`../../../../${path}`,import.meta.url),'utf8');
  if(!source.includes(`taskId: "${taskId}"`))throw Error('Task ID not found: '+taskId);
  if(!registry.includes(`"${taskId}":`))throw Error('Task not registered: '+taskId);
  backend.push({taskId,source:path,registry:'apps/runner/src/registry.ts',verifiedDeclarationAndRegistration:true});
 }
 modules.push({uiId:m.id,title:m.title,pillar:m.pillar,fixtureTier:m.tier,primaryGroup:group?.id||'overview',
  hubRoute:group?`#group/${group.id}`:'#overview',destination:item?.title||'Overview',
  primaryRoute:item?.route?'#'+item.route:'#module/'+m.id,moduleRoute:'#module/'+m.id,
  nextRoute:'#'+m.nextRoute,artifactFixture:m.artifact,backend,notes:notes[m.id]||'Payload fields, metrics, and artifact schemas still require adapter verification.'});
}
const ids=[...new Set(modules.flatMap(m=>m.backend.map(b=>b.taskId)))];
if(modules.length!==28||ids.length!==28)throw Error('Unexpected module/task coverage');
const result={generatedFrom:'Current local source; regenerate with node apps/web/signal/handoff/build-map.mjs',
 scope:'UI-to-task declaration mapping only; no live data or payload-schema validation',
 moduleCount:modules.length,uniqueRegisteredTaskCount:ids.length,modules};
await writeFile(new URL('module-map.json',import.meta.url),JSON.stringify(result,null,2)+'\n');
const md=['# Screen-to-task map','',
 'Generated from the current Signal catalog, navigation, task declarations, and runner registration. **28 UI entries cover 28 distinct registered tasks**, with two deliberate non-1:1 mappings explained below. UI IDs are not API task IDs. Payload keys and schedules have not been validated.','',
 '| Workspace | Screen | UI route | Backend task ID(s) | Next step |',
 '| --- | --- | --- | --- | --- |',...modules.map(m=>`| ${m.primaryGroup} | ${m.title} | [${m.moduleRoute}](http://127.0.0.1:4310/${m.moduleRoute}) | ${m.backend.map(b=>`[${b.taskId}](../../../..//${b.source})`).join(', ')} | [${m.nextRoute}](http://127.0.0.1:4310/${m.nextRoute}) |`),'',
 '## Non-1:1 mappings','',...Object.entries(notes).map(([id,n])=>`- **${id}:** ${n}`),'',
 'Machine-readable companion: [module-map.json](module-map.json). Regenerate: `node apps/web/signal/handoff/build-map.mjs`.'];
await writeFile(new URL('MODULE_MAP.md',import.meta.url),md.join('\n').replaceAll('../../../..//','../../../../')+'\n');
console.log(`Mapped ${modules.length} UI entries to ${ids.length} declared and registered tasks.`);
