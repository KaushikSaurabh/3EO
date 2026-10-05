/* View composition for the local prototype. All mutations are demo state only. */
window.createSignalWorkspace = function (api) {
  const { state, escape, icon, button, textButton, heading, rangeSelect, chartHTML, chart, colors,
    findings, urls, tasks, searchCard, citationCard, engineTable, findingRows, navigate, save, modal, notify, exportFile } = api;
  const modules = window.signalModules;
  const $ = selector => document.querySelector(selector);
  const link = (label, route, className = 'text-button', attrs = '') => `<a class="${className}" href="#${route}" ${attrs}>${label}${icon('arrow')}</a>`;
  const pending = () => Object.values(state.artifacts).filter(d => !d.approved && !d.lintFailed).length;
  const route = () => location.hash.slice(1) || 'overview';
  const findModule = id => modules.find(m => m.id === id);
  const moduleForFinding = { indexing:'gsc-technical-health',schema:'schema-validation',answers:'direct-answer-optimization',links:'internal-link-audit',alt:'image-alt-text-audit',speed:'core-web-vitals',discovery:'ai-discovery-files',canonical:'gsc-technical-health',sitemap:'sitemap-monitoring' };
  const initialArtifacts = {
    blog: { title:'College application checklist', heading:'Before you submit your application', kind:'Blog post', module:'blog-post-drafts', source:'Blog post drafts', text:'Before you submit your college application, check the official admission notice. Prepare your academic records, identity documents, and programme choices.\n\nBefore you submit your college application, check every field carefully. All applications close on 30 September.\n\nEDITORIAL FLAGS: The repeated introduction needs rewriting. The universal deadline is unsupported; verify the applicable institution and programme notice before publishing.', lintFailed:true, approved:false },
    answer: { title:'Scholarship application answer', heading:'How to apply for a scholarship through NSP', kind:'Direct answer', source:'Admissions pages bury the direct answer', finding:'answers', text:api.draftText, approved:false },
    schema: { title:'Article author schema', heading:'Article author schema', kind:'Structured data', source:'Article schema is missing author details', finding:'schema', text:'{\n  "@context": "https://schema.org",\n  "@type": "Article",\n  "author": {\n    "@type": "Organization",\n    "name": "EduNews Editorial Team",\n    "url": "https://edunews.today/about"\n  }\n}', approved:false },
    alt: { title:'Editorial image descriptions', heading:'Describe what each image contributes', kind:'Alt text', source:'17 editorial images need descriptive alt text', finding:'alt', text:'Image 01 · admissions-desk.jpg\nStudents reviewing application forms at a university admissions desk.\n\nImage 02 · scholarship-documents.jpg\nApplication checklist showing identity, income, and enrolment documents.\n\nReview these descriptions against the actual images before publication.', approved:false }
  };
  state.artifacts ||= structuredClone(initialArtifacts);
  state.artifacts.blog ||= structuredClone(initialArtifacts.blog);
  state.caseApprovals ||= {};
  state.moduleQuery = '';
  state.moduleCategory = 'All';
  state.implemented ||= false;
  const draftKey = () => route().startsWith('content/') && state.artifacts[route().split('/')[1]] ? route().split('/')[1] : 'answer';
  const currentDraft = () => state.artifacts[draftKey()];

  function routeName(value) {
    if(value?.startsWith('group/'))return window.signalNavigationGroups.find(g=>g.id===value.split('/')[1])?.title||'Overview';
    if(value==='work')return 'Work queue';
    if (value?.startsWith('module/')) return findModule(value.split('/')[1])?.title || 'All modules';
    return ({overview:'Overview',search:'Search performance',visibility:'AI visibility',readiness:'Answer readiness',opportunities:'Opportunities',modules:'All modules',content:'Content & fixes',automation:'Activity',reports:'Reports'})[value] || 'Opportunities';
  }
  function originLink() {
    const origin = state.journeyOrigin || 'opportunities';
    return `<a class="context-return" href="#${escape(origin)}">${icon('back')}Back to ${escape(routeName(origin))}</a>`;
  }
  function overview() {
    const resume = state.lastStep;
    const next = state.approved ? 'impact' : resume || 'finding';
    return `${heading('Visibility overview','Reports, results, and the decisions that need your attention.',false)}
      <section class="overview-reports" aria-label="Latest reports"><div class="report-lead"><span class="eyebrow">Latest report / September 2026</span><h2>Visibility is growing.<br>Scholarships are the exception.</h2><p>Search traffic rose 18.6%. AI citations reached 34%. Twelve excluded guides are the clearest opportunity to recover.</p>${textButton('Read monthly report','read-report')}</div><div class="report-index"><a href="#reports"><span>MONTHLY REVIEW</span><strong>September visibility report</strong><small>SEO · AEO · GEO / 30 Sep 2026</small>${icon('arrow')}</a><a href="#module/audit-report"><span>TECHNICAL REVIEW</span><strong>Technical & answer-readiness audit</strong><small>7 open findings · 2 resolved</small>${icon('arrow')}</a><a class="report-library" href="#group/reports">Browse reports ${icon('arrow')}</a></div></section><div class="performance-heading"><div><h2>Performance</h2><p>Explore the reporting period across SEO, AEO, and GEO.</p></div><div class="page-actions">${rangeSelect()}${button('Export','export','secondary export-button','download')}</div></div>
      <div class="page-tabs" aria-label="Signal views"><span aria-current="page">All signals</span><a href="#search">SEO performance</a><a href="#readiness">AEO readiness</a><a href="#visibility">GEO visibility</a></div>
      <section class="health-stage" aria-label="Visibility health">
        <div class="health-summary"><span class="eyebrow">Latest visibility health</span><div class="health-score">74<span>/100</span></div><span class="positive">↗ 12 points this month</span><p>Latest snapshot · 30 Sep.<br>One indexing regression needs attention.</p>${textButton('Score breakdown','score-method','')}</div>
        <div class="health-history"><div class="section-title"><h2>Health over time</h2><label class="legend"><input type="checkbox" data-control="score-pillars" ${state.scorePillars?'checked':''}>Pillar detail</label></div>${chartHTML('score-chart')}<div class="trend-note">${icon('clock')}Daily observations · latest check 30 Sep, 06:12</div></div>
        <div class="health-breakdown">${[['SEO','Search health',78,colors.blue,'search'],['AEO','Answer readiness',72,colors.violet,'readiness'],['GEO','AI presence',70,colors.green,'visibility']].map(([pillar,label,value,color,destination],i)=>`<a class="health-line" href="#${destination}"><div><span class="signal-label" style="--signal:${color}">${pillar}</span><span>${label}</span></div><strong>${value}</strong>${chartHTML(`pillar-${i}`,'mini-trend')}</a>`).join('')}<a class="text-button" href="#modules">28 modules contributing ${icon('arrow')}</a></div>
      </section>
      <div class="work-grid">
        <section class="next-action"><div class="next-action-head"><span class="action-kicker">${state.approved?'In progress':resume?'Continue your work':'Priority investigation'}</span><span class="muted">${state.approved?'Approved plan':'High priority · ~20 min'}</span></div><h2>${state.approved?'The plan is approved. Keep the fix moving.':'Recover visibility for 12 scholarship guides.'}</h2><p>${state.approved?'Your developer handoff is ready. Record implementation, then check eligibility before judging citation recovery.':'A noindex directive is excluding useful pages. Their answers are also absent from the scholarship citation sample.'}</p><div class="signal-chain"><div><span class="signal-label" style="--signal:${colors.blue}">SEO · observed</span><strong>12 pages excluded</strong></div><span class="connection-arrow">→</span><div><span class="signal-label" style="--signal:${colors.violet}">AEO · inferred</span><strong>Answers less discoverable</strong></div><span class="connection-arrow">⇢</span><div><span class="signal-label" style="--signal:${colors.green}">GEO · observed</span><strong>0 / 20 citations</strong></div></div><div class="next-action-footer"><span><strong>+8</strong> potential health points <small>· estimated</small></span>${resume||state.approved?link(state.approved?'Track implementation':'Continue investigation',next,'button'):button('Investigate issue','go-finding')}</div></section>
        <section class="daily-brief"><div class="section-title"><h2>Since your last review</h2><span>30 Sep</span></div><a class="brief-item" href="#work"><span class="brief-icon">${icon('draft')}</span><div><strong>${pending()} drafts need a decision</strong><p>Answer copy, author schema, and image descriptions.</p><span class="text-button">Open review queue ${icon('arrow')}</span></div></a><a class="brief-item" href="#opportunities"><span class="brief-icon">${icon('check')}</span><div><strong>23 URLs rechecked successfully</strong><p>Canonical targets and stale sitemap entries are resolved.</p><span class="text-button">Review findings ${icon('arrow')}</span></div></a><a class="brief-item" href="#modules"><span class="brief-icon">${icon('explore')}</span><div><strong>Go deeper with a module</strong><p>Keywords, backlinks, page experience, and more.</p><span class="text-button">Browse all 28 modules ${icon('arrow')}</span></div></a></section>
      </div>
      <div class="section-title workspace-section"><h2>Visibility in the wild</h2><span>Compare the same period across search and answers</span></div><div class="trends-grid">${searchCard()}${citationCard()}</div>
      <div class="lower-grid"><section class="panel"><div class="panel-heading-row"><h2>Next in your action plan <span>7 open</span></h2>${link('All opportunities','opportunities')}</div><div class="table-wrapper"><table class="data-table"><thead><tr><th>Priority</th><th>Opportunity</th><th>Potential</th></tr></thead><tbody>${findingRows(findings.slice(1,4),true)}</tbody></table></div><div class="queue-footer">${icon('link')} Prioritized by reach, evidence, and estimated effort.</div></section>${engineTable()}</div>`;
  }

  function modulesPage() {
    return `${heading('All modules','Choose a question to investigate. Each module connects its evidence to your next action.',false)}
      <div class="module-search"><label class="search-input">${icon('search')}<input type="search" name="module-search" autocomplete="off" aria-label="Search modules" placeholder="Find a module, e.g. backlinks…" value="${escape(state.moduleQuery)}" data-control="module-search"></label><div class="segmented" aria-label="Module category">${['All','Search','Answers','AI visibility','Reports'].map(c=>`<button data-action="module-category-${c}" aria-pressed="${state.moduleCategory===c}">${c}</button>`).join('')}</div></div><div id="module-results"></div>`;
  }
  function updateModules() {
    const host=$('#module-results');if(!host)return;
    const items=modules.filter(m=>(state.moduleCategory==='All'||m.category===state.moduleCategory)&&`${m.title} ${m.description}`.toLowerCase().includes(state.moduleQuery.toLowerCase()));
    host.innerHTML=items.length?`<div class="filter-caption">${items.length} modules · select one to inspect its observations and outputs</div><div class="module-collections">${['Search','Answers','AI visibility','Reports'].map(category=>{const group=items.filter(m=>m.category===category);return group.length?`<section class="module-group"><div class="section-title"><h2>${category}</h2><span>${group.length} modules</span></div>${group.map(m=>`<a href="#module/${m.id}" class="module-row" aria-label="${escape(m.title)}"><span class="module-icon">${icon(category==='Search'?'search':category==='Answers'?'answer':category==='Reports'?'report':'geo')}</span><div><strong>${m.title}</strong><p>${m.description}</p><small>${m.tier==='A'?'Automatic monitoring':m.tier==='B'?'Drafts for your review':'Metered research'}</small></div>${icon('arrow')}</a>`).join('')}</section>`:'';}).join('')}</div>`:`<div class="empty-state"><h3>No modules match “${escape(state.moduleQuery)}”</h3><p>Try a topic such as schema, keywords, or citations.</p>${button('Clear module filters','clear-modules','secondary','')}</div>`;
  }
  function table(columns,rows) {return `<div class="table-wrapper"><table class="data-table"><thead><tr>${columns.map(c=>`<th scope="col">${escape(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map((cell,i)=>`<td ${i===0?'class="question-text"':''}>${escape(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;}
  const moduleViews = window.createModuleViews(api);
  function moduleDetail(id) { return moduleViews.page(id); }
  function drawModule(id) { moduleViews.decorate(id); }

  const cases = {
    schema:{module:'schema-validation',lead:'Give readers and machines the same author identity.',explanation:'Six Article objects omit an author. The visible byline exists, but the structured data does not carry it through.',columns:['Page','Visible byline','Article.author'],rows:[['/admissions/cuet-guide','EduNews Editorial Team','Missing'],['/exams/cbse-dates','EduNews Editorial Team','Missing'],['/scholarships/nsp-guide','EduNews Editorial Team','Missing']],fix:'Add the author already shown on the page to each Article object. Do not invent a person or entity solely for structured data.',verify:'Validate the generated markup, deploy through your review process, then recheck all six pages.',artifact:'schema',next:'Review author schema',code:'"author": {\n  "@type": "Organization",\n  "name": "EduNews Editorial Team",\n  "url": "https://edunews.today/about"\n}'},
    answers:{module:'direct-answer-optimization',lead:'Put the useful answer before the introduction.',explanation:'Four admissions pages delay the main answer beyond the opening paragraphs. The suggested rewrite brings eligibility and next steps into the first screen.',columns:['Page','Answer begins','Draft'],rows:[['/admissions/cuet-guide','Paragraph 7','Ready for review'],['/scholarships/application-guide','Paragraph 6','Ready for review'],['/admissions/documents','Paragraph 5','Ready for review']],fix:'Lead with a concise factual answer, preserve the context below it, and link to the official eligibility notice.',verify:'Review the facts with the editor, compare the rendered page, and repeat the same answer-query sample.',artifact:'answer',next:'Review answer draft',code:''},
    alt:{module:'image-alt-text-audit',lead:'Describe the information the image adds.',explanation:'Seventeen editorial images across nine pages have no alt description. Decorative images should keep empty alt text; these samples convey application guidance.',columns:['Image','Page','Current alt'],rows:[['admissions-desk.jpg','/admissions/cuet-guide','Missing'],['scholarship-documents.jpg','/scholarships/application-guide','Missing'],['exam-calendar.jpg','/exams/cbse-dates','Missing']],fix:'Check each image in context. Use the generated description as an editable starting point, not a verified account of the image.',verify:'Review against the actual image, update appropriate alt attributes, then re-crawl the nine pages.',artifact:'alt',next:'Review image descriptions',code:''},
    links:{module:'internal-link-audit',lead:'Help readers reach the guide they came for.',explanation:'The scholarship hub links to eight retired URLs. Those links end in a 404 instead of the current application guidance.',columns:['Source','Broken destination','Suggested destination'],rows:[['/scholarships','/nsp-2025','/scholarships/national-scholarship-portal'],['/scholarships','/post-matric-old','/scholarships/post-matric-scholarship'],['/admissions','/cuet-2025','/admissions/cuet-guide']],fix:'Replace internal destinations after confirming their intent. Preserve descriptive anchor text and avoid routing unrelated links to the homepage.',verify:'Crawl every changed source page and confirm each replacement returns a relevant 200 response.',next:'Approve link repair plan',code:''},
    speed:{module:'core-web-vitals',lead:'Improve the first useful view on mobile.',explanation:'Three landing pages exceed the 2.5-second LCP threshold in the fixture’s 28-day mobile field window. Lab observations point to the leading image.',columns:['Page','Mobile p75 LCP','Largest element'],rows:[['/admissions','3.2 s','Hero image'],['/scholarships','3.0 s','Hero image'],['/exams','2.8 s','Feature image']],fix:'Resize and compress the leading image, serve responsive sizes, and inspect whether its request starts late. Validate with a lab test before deploying.',verify:'Compare equivalent lab runs immediately; allow the rolling field-data window to reflect the change.',next:'Approve performance plan',code:''},
    discovery:{module:'ai-discovery-files',lead:'Keep discovery references consistent with the site.',explanation:'The optional llms.txt file points to a retired sitemap. The current sitemap is available, but this reference has not been updated.',columns:['File','Reference','Observed response'],rows:[['/llms.txt','/sitemap-old.xml','404'],['/robots.txt','/sitemap.xml','200'],['/sitemap.xml','Current page list','200']],fix:'Update the sitemap reference in llms.txt. This improves consistency; llms.txt does not guarantee engine discovery or citation.',verify:'Fetch the published file, follow each listed link, and confirm successful responses.',next:'Approve discovery-file plan',code:'- Sitemap: https://edunews.today/sitemap.xml'},
    canonical:{module:'gsc-technical-health',lead:'Canonical targets now match the intended pages.',explanation:'Fourteen duplicate targets were corrected and rechecked on 10 September.',columns:['Check','Previous','Rechecked'],rows:[['Canonical destination','Duplicate target','Correct target'],['HTTP response','200','200'],['Affected URLs','14','0 remaining']],fix:'No further action required for this finding.',verify:'Continue monitoring for recurrence.',next:'View source module',code:''},
    sitemap:{module:'sitemap-monitoring',lead:'The sitemap reflects the current site.',explanation:'Nine stale entries were removed and verified on 17 September.',columns:['Check','Previous','Rechecked'],rows:[['Retired URLs listed','9','0'],['Sitemap response','200','200'],['XML validation','Valid','Valid']],fix:'No further action required for this finding.',verify:'Continue monitoring for new retired URLs.',next:'View source module',code:''}
  };
  function opportunity(id) {
    const f=findings.find(f=>f.id===id),c=cases[id];if(!f||!c)return modulesPage();
    const source=findModule(c.module);
    return `${originLink()}<div class="journey-heading"><span class="severity ${f.severity.toLowerCase()}">${f.severity} · ${f.pillar}</span><h1>${f.title}</h1><p>${c.lead}</p></div><div class="case-facts"><span>First seen <strong>${f.first}</strong></span><span>Last checked <strong>${f.last}, 06:12</strong></span><span>${f.pages} affected URLs</span><span>Detected by <a href="#module/${c.module}">${source?.title||c.module}</a></span></div><div class="module-layout"><div><section class="panel evidence-card case-section"><span class="eyebrow">Evidence</span><h2>${c.lead}</h2><p>${c.explanation}</p>${table(c.columns,c.rows)}<p class="module-meta">Representative observations from the demo fixture; full affected count shown above.</p></section><section class="panel evidence-card case-section"><span class="eyebrow">Recommended fix</span><h2>${f.status==='Resolved'?'Verified and monitored':'A specific change to review'}</h2><p>${c.fix}</p>${c.code?`<pre class="code-block">${escape(c.code)}</pre>`:''}<div class="journey-actions">${c.artifact?link(c.next,`content/${c.artifact}`,'button'):f.status==='Resolved'?link(c.next,`module/${c.module}`,'button secondary'):button(state.caseApprovals[id]?'Plan approved':c.next,`approve-case-${id}`)}${button('Download handoff',`case-export-${id}`,'secondary','download')}</div></section></div><aside class="module-rail"><span class="eyebrow">After the change</span><h2>Verify the outcome</h2><p>${c.verify}</p><div class="aside-detail"><div><span>Observed state</span><strong>${f.status}</strong></div><div><span>Potential health impact</span><strong>${f.impact}</strong></div><div><span>Review</span><strong>${state.caseApprovals[id]?'Plan approved':'Not yet approved'}</strong></div></div><div class="notice">${f.status==='Resolved'?'This finding has a successful recheck in the fixture.':'Approval is a handoff decision. The finding stays open until a successful recheck.'}</div>${link('All opportunities','opportunities')}</aside></div>`;
  }

  function draftBody(d,key) {
    if(d.editing)return `<label class="muted">Edit suggested ${key==='schema'?'schema':'copy'}<textarea class="draft-editor" name="draft-text" autocomplete="off" spellcheck="${key==='schema'?'false':'true'}" aria-label="Draft text">${escape(d.text)}</textarea></label><p class="module-meta">Edits stay in this local session when you move between drafts.</p>${button('Save draft','save-draft','secondary','check')}`;
    if(key==='schema')return `<p class="muted">Proposed author block for 6 Article objects. Confirm that this identity matches the visible byline.</p><pre class="code-block">${escape(d.text)}</pre>`;
    return `<article class="draft-preview"><h3>${escape(d.heading)}</h3>${d.text.split('\n\n').map(p=>`<p>${escape(p).replaceAll('\n','<br>')}</p>`).join('')}</article>`;
  }
  function content() {
    const key=draftKey(),d=currentDraft();
    return `${heading('Content & fixes','A focused place to review, improve, and hand off the work.',false)}<div class="content-workspace"><aside class="draft-queue"><div class="section-title"><h2>Review queue</h2><span>${pending()} pending</span></div>${Object.entries(state.artifacts).map(([id,draft])=>`<a href="#content/${id}" class="draft-item ${key===id?'selected':''}" ${key===id?'aria-current="page"':''}><span class="tier-label">${draft.kind}</span><strong>${draft.title}</strong><span class="status-text ${draft.approved?'':'pending'}">${draft.lintFailed?'Quality check failed':draft.approved?'Approved for handoff':'Needs your review'}</span></a>`).join('')}<div class="related-links"><span>Developer handoff</span>${link(state.approved?'Track indexing fix':'Review indexing fix',state.approved?'impact':'fix','text-button','data-investigate="true"')}</div></aside><section class="editor-surface"><div class="editor-heading"><span class="eyebrow">${d.kind} / draft review</span><span class="status-text ${d.approved?'':'pending'}">${d.lintFailed?'Quality check failed':d.approved?'Approved':'Pending review'}</span></div><h2>${d.title}</h2><div class="draft-context">${icon('link')}<span>${d.module?'Generated by':'Addresses'} <a href="#${d.module?`module/${d.module}`:`opportunity/${d.finding}`}" data-investigate="true">${d.source}</a></span></div><div class="evidence-tabs"><button data-action="draft-preview" aria-pressed="${!d.editing}">Draft preview</button><button data-action="draft-edit" aria-pressed="${!!d.editing}">Edit draft</button></div><div id="draft-content">${draftBody(d,key)}</div><div class="editor-check"><span class="eyebrow">Before you approve</span><p>${key==='blog'?'Remove repeated passages and check every deadline against the relevant institution’s admission notice. The original draft failed these checks.':key==='schema'?'Check the author identity against the published byline. The draft must not add an unsupported person or organization.':key==='alt'?'Compare each description with the actual image. Decorative images may need empty alternative text instead.':'Verify the eligibility and application requirements against the official scheme notice. Keep those source links with the final page.'}</p>${key==='blog'?`<label class="review-check"><input type="checkbox" data-control="blog-checks" ${d.editing?'disabled':''} ${!d.lintFailed?'checked':''}> I verified source claims and removed repeated phrases</label>`:''}</div><div class="journey-actions"><span class="muted">${d.lintFailed?'Resolve the editorial checks before approval.':d.approved?'Ready to download. Nothing has been published.':'Approval marks this draft ready for handoff.'}</span>${d.lintFailed?'<button class="button" disabled>Approve draft</button>':d.approved?button('Download approved draft','download-draft','secondary','download'):button('Approve draft','approve-draft','','check')}</div></section></div>`;
  }

  function commandSearch() {
    modal(`<div class="command-search"><h2>Find your next step</h2><label class="search-input">${icon('search')}<input type="search" name="command-search" autocomplete="off" aria-label="Find pages, modules, or findings" placeholder="Search modules, findings, or pages…" data-control="command-search"></label><div class="command-results" id="command-results"></div></div>`);
    updateCommand('');$('#dialog-body input').focus();
  }
  function updateCommand(query) {
    const q=query.toLowerCase();
    const results=[...window.signalNavigationGroups.map(g=>({label:g.title,group:'Workspace',route:`group/${g.id}`})),{label:'Work queue',group:'Workspace',route:'work'},...modules.map(m=>({label:m.title,group:m.category,route:`module/${m.id}`})),...findings.map(f=>({label:f.title,group:'Opportunity',route:f.id==='indexing'?'finding':`opportunity/${f.id}`}))].filter(r=>r.label.toLowerCase().includes(q)).slice(0,8);
    $('#command-results').innerHTML=results.length?results.map(r=>`<a href="#${r.route}" aria-label="${escape(r.label)}" data-command-result="true" data-investigate="true"><span><strong>${escape(r.label)}</strong><small>${r.group}</small></span>${icon('arrow')}</a>`).join(''):'<p class="empty-state">No results. Try “schema”, “rank”, or “scholarship”.</p>';
  }

  function decorate(current) {
    if(['finding','evidence','fix','impact'].includes(current)) {
      state.lastStep=current;save();
      const crumb=$('.journey-breadcrumb');if(crumb)crumb.insertAdjacentHTML('beforebegin',originLink());
      if(current==='finding')$('.journey-heading').insertAdjacentHTML('beforeend','<div class="related-links"><span>Detected by</span><a href="#module/gsc-technical-health">GSC technical health</a><span>Connected to</span><a href="#module/ai-citation-tracking">AI citation tracking</a></div>');
      if(current==='impact'&&state.approved) {
        const action=$('[data-action="preview-recheck"]');
        if(action)action.disabled=!state.implemented;
        const actions=$('.evidence-card .journey-actions');
        actions.insertAdjacentHTML('beforebegin',`<section class="implementation-steps"><h3>Keep the handoff moving</h3><div><span class="status-text">✓ Reviewed</span><p>The fix plan has been approved.</p></div><div><span class="status-text ${state.implemented?'':'pending'}">${state.implemented?'✓ Implementation recorded':'2 · Awaiting developer'}</span><p>${state.implemented?'Marked as implemented in this demo. No real site change was made.':'Your developer needs to deploy the template change.'}</p>${!state.implemented?button('Mark implemented in demo','mark-implemented','secondary','check'):''}</div><div><span class="muted">3 · Verify eligibility, then observe citations</span><p>The scenario button below previews the recheck. Measured health stays unchanged.</p></div></section>`);
      }
      if(current==='evidence'&&state.evidenceTab==='urls') {
        const tbody=$('.evidence-card tbody');
        if(tbody)tbody.innerHTML=urls.map((url,i)=>`<tr><td><details class="source-table"><summary><code>${url}</code></summary><div><strong>Captured 30 Sep, 06:${String(9+i%4).padStart(2,'0')} IST</strong><p>Crawler: HTTP 200 · robots meta: noindex, follow</p><p>GSC: excluded by noindex tag · last inspected 30 Sep</p><p>Canonical matches the requested URL. robots.txt permits the request.</p></div></details></td><td><span class="negative">noindex</span></td></tr>`).join('');
      }
    }
    if(current==='modules')updateModules();
    if(current==='module')drawModule(route().split('/')[1]);
    if(current==='search') {
      const links=$('.task-list');
      if(links)links.outerHTML=`<section class="module-group workspace-section"><div class="section-title"><h2>Investigate search performance</h2>${link('All search modules','modules')}</div><div class="related-links">${link('Keyword research','module/keyword-research')}${link('Rank tracking','module/rank-tracking')}${link('Backlink audit','module/backlink-audit')}${link('Competitor benchmark','module/competitor-serp-benchmark')}${link('Core Web Vitals','module/core-web-vitals')}</div></section>`;
    }
    if(current==='readiness')$('.page-heading').insertAdjacentHTML('afterend',`<div class="page-tabs"><span>Answer readiness</span><a href="#module/ai-crawler-access">Crawler access</a><a href="#module/schema-validation">Structured data</a><a href="#module/direct-answer-optimization">Direct answers</a><a href="#module/ai-discovery-files">Discovery files</a></div>`);
    if(current==='visibility')$('.page-heading').insertAdjacentHTML('afterend',`<div class="page-tabs"><span>AI visibility</span><a href="#module/ai-citation-tracking">Citation observations</a><a href="#module/competitor-battlecards">Competitor battlecards</a><a href="#module/competitor-discovery">Discovered competitors</a></div>`);
  }

  function handleAction(action) {
    if(action==='mark-implemented'){state.implemented=true;save();api.render({focus:false});return true;}
    if(action.startsWith('module-category-')){state.moduleCategory=action.slice(16);api.render({focus:false});return true;}
    if(action==='clear-modules'){state.moduleQuery='';state.moduleCategory='All';api.render({focus:false});return true;}
    if(action==='module-export') {const m=findModule(route().split('/')[1]);const cell=v=>'"'+String(v).replaceAll('"','""')+'"';exportFile(`3eo-${m.id}-demo.csv`,[m.columns,...m.rows].map(row=>row.map(cell).join(',')).join('\n'),'text/csv');return true;}
    if(action.startsWith('approve-case-')){state.caseApprovals[action.slice(13)]=true;save();api.render({focus:false});notify('Plan approved in this demo. Implementation and recheck are still required.');return true;}
    if(action.startsWith('case-export-')){const id=action.slice(12),c=cases[id],f=findings.find(f=>f.id===id);exportFile(`3eo-${id}-handoff.md`,`# ${f.title}\n\nIllustrative demo handoff.\n\nEvidence: ${c.explanation}\n\nFix: ${c.fix}\n\nVerify: ${c.verify}\n`);return true;}
    if(['draft-edit','draft-preview','save-draft','approve-draft','download-draft'].includes(action)) {
      const d=currentDraft(),key=draftKey();
      if(action==='draft-edit')d.editing=true;
      if(action==='draft-preview')d.editing=false;
      if(action==='save-draft'){if(!d.text.trim()){notify('Add draft text before saving.');return true;}d.editing=false;d.approved=false;notify('Draft saved for review.');}
      if(action==='approve-draft'){if(d.lintFailed||d.editing||!d.text.trim()){notify('Save a non-empty draft before approving.');return true;}d.approved=true;notify('Draft approved for handoff. Nothing has been published.');}
      if(action==='download-draft'){exportFile(`${key}-approved-demo.md`,`# ${d.title}\n\n${d.text}\n\nDemo approval only. Verify before publishing.\n`);return true;}
      if(key==='answer'){state.draftText=d.text;state.draftApproved=d.approved;}save();api.render({focus:false});return true;
    }
    if(action==='crawler-detail'){navigate('module/ai-crawler-access');return true;}
    if(action==='battlecard'){navigate('module/competitor-battlecards');return true;}
    return false;
  }
  document.addEventListener('change',event=>{if(event.target.dataset.control==='blog-checks'){currentDraft().lintFailed=!event.target.checked;currentDraft().approved=false;save();api.render({focus:false});notify('Editorial checks recorded in this demo. Review the draft before approving.');}});
  document.addEventListener('input',event=>{
    if(event.target.dataset.control==='module-search'){state.moduleQuery=event.target.value;updateModules();}
    if(event.target.dataset.control==='command-search')updateCommand(event.target.value);
    if(event.target.matches('.draft-editor')){const d=currentDraft();d.text=event.target.value;d.approved=false;if(draftKey()==='blog')d.lintFailed=true;if(draftKey()==='answer'){state.draftText=d.text;state.draftApproved=false;}save();}
  });
  document.addEventListener('click',event=>{
    const a=event.target.closest('a');if(!a)return;
    if(a.dataset.investigate && !['finding','evidence','fix','impact'].includes(route()) && !route().startsWith('opportunity/')){state.journeyOrigin=route();save();}
    if(a.dataset.commandResult)$('#detail-dialog').close();
    if(a.classList.contains('health-line')&&event.target.closest('svg[tabindex]'))event.preventDefault();
  });
  $('#find-anything').addEventListener('click',commandSearch);
  document.addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){event.preventDefault();if(!$('#detail-dialog').open)commandSearch();}});
  function reset(){moduleViews.reset();state.artifacts=structuredClone(initialArtifacts);state.lastStep=null;state.journeyOrigin=null;state.implemented=false;state.caseApprovals={};state.moduleQuery='';state.moduleCategory='All';}
  return { overview,modulesPage,moduleDetail,opportunity,content,decorate,handleAction,routeName,reset,pending };
};
