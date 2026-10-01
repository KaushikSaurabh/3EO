"""One-time integration of the reviewed workspace views into the existing prototype."""
from pathlib import Path
p = Path(__file__).with_name('signal.js')
s = p.read_text(encoding='utf-8')
s = s.replace("const colors = {blue:'#2b4ce5',violet:'#8753db',orange:'#dc792b',green:'#138477',pink:'#d24b82',muted:'#aab4ca'}", "const colors = {blue:'#527a99',violet:'#8a7097',orange:'#a57b45',green:'#2c6654',pink:'#b27583',muted:'#a9b3ad'}")
start=s.index('  const navItems = [')
end=s.index('  const scores =',start)
s=s[:start]+'''  const navItems = [
    ['YOUR WORKSPACE'], ['overview','Overview','overview'], ['opportunities','Opportunities','target','7'],
    ['INTELLIGENCE'], ['search','Search performance','search'], ['readiness','Answer readiness','answer'], ['visibility','AI visibility','geo'],
    ['WORK & TOOLS'], ['content','Content & fixes','draft','3'], ['modules','All modules','explore'], ['reports','Reports','report'], ['automation','Activity','automation']
  ];
'''+s[end:]
s=s.replace('draftText:state.draftText}', 'draftText:state.draftText,artifacts:state.artifacts,lastStep:state.lastStep,journeyOrigin:state.journeyOrigin,implemented:state.implemented,caseApprovals:state.caseApprovals}')
s=s.replace("function navigate(route){if(location.hash", "function navigate(route){if(['finding','evidence','fix','impact'].includes(route)&&!['finding','evidence','fix','impact'].includes(location.hash.slice(1))){state.journeyOrigin=location.hash.slice(1)||'overview';save();}if(location.hash")
# These view bodies move to workspace.js; keep their public names for the route registry.
lines=s.splitlines()
for i,line in enumerate(lines):
    if line.startswith('  function overview()'): lines[i]='  function overview(){ return workspace.overview(); }'
    elif line.startswith('  function contentPage()'): lines[i]='  function contentPage(){ return workspace.content(); }'
    elif line.startswith('  function genericFinding('): lines[i]="  function genericFinding(id){state.journeyOrigin=location.hash.slice(1)||'opportunities';save();navigate(`opportunity/${id}`);}"
    elif line.startswith('  function draftPreview()'): lines[i]=''
s='\n'.join(lines)+'\n'
insert=s.index("  let currentRoute='overview';")
s=s[:insert]+'''  const workspace = window.createSignalWorkspace({state,escape,icon,button,textButton,heading,rangeSelect,chartHTML,chart,colors,findings,urls,tasks,searchCard,citationCard,engineTable,findingRows,navigate,save,modal,notify,exportFile,render,draftText});
'''+s[insert:]
s=s.replace("const raw=location.hash.slice(1)||'overview';", "const raw=location.hash.slice(1)||'overview';\n    const parts=raw.split('/');")
s=s.replace('const routes={overview,opportunities,', "const routes={overview,opportunities,modules:()=>workspace.modulesPage(),module:()=>workspace.moduleDetail(parts[1]),opportunity:()=>workspace.opportunity(parts[1]),")
s=s.replace("currentRoute=routes[raw]?raw:'overview';", "currentRoute=routes[parts[0]]?parts[0]:'overview';")
s=s.replace("currentRoute===item[0]||(['finding'", "currentRoute===item[0]||(currentRoute==='module'&&item[0]==='modules')||(currentRoute==='opportunity'&&item[0]==='opportunities')||(['finding'")
s=s.replace("item[0]==='content'&&state.draftApproved?'2':item[3]", "item[0]==='content'?workspace.pending():item[3]")
s=s.replace("navItems.find(i=>i[0]===currentRoute)?.[1]||'Opportunities'", "currentRoute==='module'?workspace.routeName(raw):navItems.find(i=>i[0]===currentRoute)?.[1]||'Opportunities'")
s=s.replace('drawPage(currentRoute);\n    if(focus)', 'drawPage(currentRoute);\n    workspace.decorate(currentRoute);\n    if(focus)')
s=s.replace('const action=target.dataset.action;','const action=target.dataset.action;\n    if(workspace.handleAction(action,target))return;')
s=s.replace("if(action==='preview-recheck'){if(!state.approved)return;", "if(action==='preview-recheck'){if(!state.approved||!state.implemented)return;")
# Remove superseded draft and crawler/battlecard handlers instead of leaving dead paths.
s='\n'.join(line for line in s.splitlines() if not any(line.lstrip().startswith("if(action==='"+a+"')") for a in ['draft-edit','draft-preview','save-draft','approve-draft','download-draft','crawler-detail','battlecard']))+'\n'
s=s.replace("state.taskTier='All tiers';save();navigate('overview')", "state.taskTier='All tiers';workspace.reset();save();navigate('overview')")
s=s.replace("drawPage(currentRoute),150)", "{drawPage(currentRoute);if(currentRoute==='module')workspace.decorate(currentRoute);},150)")
s=s.replace("heading('Automation','Know what ran, what needs a decision, and what costs money.'", "heading('Activity','Know what ran, what needs a decision, and what costs money.'")
s=s.replace('<h2>Five engines. Five different views of your brand.</h2>','<h2>Citation trends by engine</h2>')
s=s.replace('<h2>A month of progress. A clear next move.</h2>','<h2>Health over time</h2>')
p.write_text(s,encoding='utf-8')
print('Integrated workspace routes, reviewed navigation, context, persistence, and draft-specific actions.')
