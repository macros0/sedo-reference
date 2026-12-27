"use strict";
const catalog=window.SEDO_CATALOG;
const $=id=>document.getElementById(id);
const envNames={prod:"Продуктивный",test:"Тестовый"};
const node=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
const normalize=s=>String(s||"").toLocaleLowerCase("ru").replaceAll("ё","е");
if(catalog.checked_at){
 const checkedAt=journalDate(catalog.checked_at_utc??catalog.checked_at);
 if(checkedAt)document.querySelector('header small').textContent='Каталог проверен '+observationDate(checkedAt);
}
const messages=new Map(),documentSourceRows=new Set(catalog.document_sources||[]);
const schemaObservationInstants=new Map((catalog.schema_updates||catalog.updates||[]).map(event=>
 [event.revision_id,journalObservation(event).instant]));
for(const r of [...catalog.revisions,...catalog.registry,...documentSourceRows]){
 if(r.revision_id&&r.display_revision_id&&r.display_revision_id!==r.revision_id)continue;
 if(!messages.has(r.number))messages.set(r.number,{number:r.number,titles:new Set(),modules:new Set(),rows:[],revisions:[],documents:[]});
 const m=messages.get(r.number);m.titles.add(r.title);if(r.module)m.modules.add(r.module);
 if(r.revision_id)m.revisions.push(r);
 else if(documentSourceRows.has(r))m.documents.push(r);
 else m.rows.push(r);
}
// Cards, selectors and comparison defaults use the same editions.
// Direct links and journal events resolve against the complete catalog.
for(const m of messages.values())m.revisions=latestDocumentEditions(m.revisions);
const route=(number,env,rev,field)=>new URLSearchParams(Object.fromEntries(Object.entries({message:number,env,rev,field}).filter(([,v])=>v))).toString();
const go=(number,env,rev,field)=>{location.hash=route(number,env,rev,field)};
function anchor(text,hash,cls){const a=node("a",cls,text);a.href="#"+hash;return a}
function external(text,url){const a=node("a","source",text);a.href=url;a.target="_blank";a.rel="noopener";return a}
function officialDocumentURL(r){return r.document_official_url||r.document_url}
function documentDownload(r){const a=node("a","source","Скачать DOCX");a.href=r.document_download;a.download=r.document_filename;return a}
function appendSchemaOrigin(card,r){
 if(!r.schema_path)return;
 const file=r.schema_path.split("/").pop(), line=node("p","meta schema-origin","Первоисточник XSD · ");
 const origin=r.archive_url?.split("#")[0], service=r.schema_source_url;
 const filename=url=>window.SedoReviewJournal.sourceFilename(url,url);
 const step=()=>line.append(document.createTextNode(" → "));
 const archiveFile=(path,url,name)=>{
  if(!url){line.append(document.createTextNode(path));return}
  const link=node("a","source",path);link.href=url;link.download=name;
  link.title="Скачать исходный файл XSD";line.append(link);
 };
 if(r.schema_publication_page){
  line.append(external("Страница СФР ("+new URL(r.schema_publication_page).host+new URL(r.schema_publication_page).pathname+")",r.schema_publication_page));
  step();
 }
 if(r.schema_source_type==="wsdl"){
  if(service){line.append(external("WSDL шлюза СФР",service));step()}
  if(r.schema_docx_location){
   line.append(document.createTextNode("Файл из DOCX · "));
   if(r.schema_docx_url)line.append(external(r.schema_docx_location,r.schema_docx_url));
   else line.append(document.createTextNode(r.schema_docx_location));
   step();
   if(r.schema_docx_path===r.schema_declaration_path){
    line.append(document.createTextNode("Файл объявления корня · "));
   }
   archiveFile(r.schema_docx_path,r.schema_docx_download,r.schema_docx_path.split("/").pop());
   if(r.schema_docx_path!==r.schema_declaration_path){
    const declaration=r.schema_declaration_path.split("/").pop();
    step();line.append(document.createTextNode("Файл объявления корня · "));
    if(r.schema_declaration_url){line.append(external(declaration,r.schema_declaration_url));step()}
    archiveFile(r.schema_declaration_path,r.schema_declaration_download,declaration);
   }
   step();line.append(document.createTextNode("Точка входа XSD · "));
   if(r.schema_path===r.schema_declaration_path)line.append(document.createTextNode(r.schema_path));
   else archiveFile(r.schema_path,r.schema_file_download,r.schema_file_name||file);
  }else if(r.schema_declaration_path){
   const declaration=r.schema_declaration_path.split("/").pop();
   if(r.schema_declaration_url){line.append(external(declaration,r.schema_declaration_url));step()}
   line.append(document.createTextNode("Файл из DOCX · "));
   archiveFile(r.schema_declaration_path,r.schema_declaration_download,declaration);
   step();line.append(document.createTextNode("Точка входа XSD · "));
   archiveFile(r.schema_path,r.schema_file_download,r.schema_file_name||file);
  }else{
   const digest=r.dependencies?.find(([name])=>name===file)?.[1];
   const original=window.SedoReviewJournal.remoteSchemaSource(r,r.schema_path,digest);
   if(r.schema_original_url||original)line.append(external(file,r.schema_original_url||original.url));
   else line.append(document.createTextNode(file));
  }
 }else{
  if(origin?.startsWith("manual:")){
   line.append(document.createTextNode("Загруженный архив "+filename(origin)));
  }else if(origin){
   const embedded=r.schema_source_type==="wsdl_bridge"||r.archive_url.includes("#embedded=");
   line.append(external((embedded?"Документ ":"Архив ")+filename(origin),origin));
   if(embedded){
    step();
    const inline=r.archive_url.includes("#schema-");
    const attachment=r.schema_source_type==="wsdl_bridge"?"":r.archive_name?.replace(/ \(из DOCX\)$/,"");
    line.append(document.createTextNode(inline?"Схема в тексте документа":attachment&&attachment!==file?"Вложение "+attachment:"Вложенная XSD"));
   }
  }
  step();
  archiveFile(r.schema_path,r.schema_file_download,r.schema_file_name||file);
  if(r.schema_source_type==="wsdl_bridge"&&service){
   line.append(document.createTextNode(" · Зависимости из "),external("WSDL шлюза СФР ("+new URL(service).hostname+")",service));
  }
 }
 if(!r.schema_publication_page)line.append(document.createTextNode(origin?.startsWith("manual:")?" · "+(r.manual_source?.label||"Ручная загрузка"):" · Страница публикации не сохранена"));
 card.append(line);
}
function appendSchemaReview(container,r){
 const review=r.schema_review;
 if(!review)return;
 const coverage="Проверено таблиц или строк: "+review.tables+" · XML-примеров: "+review.examples+".";
 const found=review.findings.length;
 const report=node("section","schema-review");
 container.append(report);
 if(!found){
  const status=review.tables||review.examples?"В проверенной части расхождений не найдено.":"Сопоставимых таблиц и XML-примеров для автоматической проверки не найдено.";
  report.append(node("p","meta",status+" "+coverage));
  const notes=review.notes||[];
  if(notes.length){
   const details=node("details","schema-review-notes");
   details.append(node("summary","","Подробности проверки ("+notes.length+")"));
   for(const note of notes)details.append(node("p","meta",note));
   report.append(details);
  }
  return;
 }
 const button=node("button","open","Показать замечания ("+found+")");
 button.type="button";button.setAttribute("aria-expanded","false");
 const details=node("div","schema-review-details");details.hidden=true;
 report.append(button,details);
 button.onclick=()=>{
  if(!details.children.length){
   details.append(node("p","meta",coverage));
   for(const note of review.notes||[])details.append(node("p","meta",note));
   for(const issue of review.findings){
    const item=node("article","schema-review-item");
    item.append(node("h3","",issue.kind));
    const evidence=node("dl","");
    for(const [label,value] of [["Место в спецификации",issue.location],["В спецификации",issue.spec],["Место в XSD",issue.xlocation],["В схеме",issue.xsd],["Последствие",issue.impact]]){
     if(value)evidence.append(node("dt","",label),node("dd","",value));
    }
    item.append(evidence);
    for(const target of window.SedoReviewJournal?.fieldLinks(r,issue)||[]){
     const a=node("a","source",target.text);a.href=target.href;item.append(node("br"),a);
    }
    details.append(item);
   }
  }
  details.hidden=!details.hidden;
  button.setAttribute("aria-expanded",String(!details.hidden));
  button.textContent=details.hidden?"Показать замечания ("+found+")":"Скрыть замечания ("+found+")";
 };
}
const recommendationStatusNames={planned:"Планируемые (тест)",production:"Продуктив",obsolete:"Устаревшие сообщения"};
const recommendationDate=value=>value.split("-").reverse().join(".");
function recommendationStatus(recommendation){
 return node("span","badge recommendation-status "+recommendation.status,recommendationStatusNames[recommendation.status]);
}
function appendRecommendationSources(container,recommendation){
 const list=node("ul","recommendation-source-list");
 for(const source of recommendation.sources){
  const item=node("li");
  const label=source.label+(source.date?" · "+recommendationDate(source.date):"");
  item.append(external(label,source.url));
  list.append(item);
 }
 container.append(list);
}
function appendRecommendationDescription(container,recommendation){
 for(const paragraph of recommendation.description)container.append(node("p","",paragraph));
 if(recommendation.note)container.append(node("p","meta",recommendation.note));
}
function recommendationsRoute(number,status){
 return new URLSearchParams({recommendations:"1",...(number?{message:number}:{}),...(status?{status}:{})}).toString();
}
function recommendationRoute(recommendation,number,status){
 return new URLSearchParams({recommendation:recommendation.id,...(number?{message:number}:{}),...(status?{status}:{})}).toString();
}
function recommendationLink(recommendation,number,status){
 return anchor(recommendation.title,recommendationRoute(recommendation,number,status),"recommendation-link");
}
function recommendationCopy(hash,label="Копировать ссылку",inputLabel="Ссылка на рекомендацию"){
 const control=node("div","recommendation-copy");
 const button=node("button","",label);
 button.type="button";
 const feedback=node("span");
 feedback.setAttribute("role","status");
 control.append(button,feedback);
 button.onclick=async()=>{
  const url=new URL(location.href);
  url.search="";
  url.hash=hash;
  try{
   await navigator.clipboard.writeText(url.href);
   feedback.textContent="Ссылка скопирована";
  }catch{
   const input=node("input");
   input.readOnly=true;
   input.value=url.href;
   input.setAttribute("aria-label",inputLabel);
   feedback.replaceChildren(node("span","","Скопируйте ссылку вручную"),input);
   input.select();
  }
 };
 return control;
}
function recommendationInfo(recommendation){
 const info=node("div","recommendation-info");
 const date=node("time","meta",recommendationDate(recommendation.date));
 date.dateTime=recommendation.date;
 info.append(recommendationStatus(recommendation),date);
 return info;
}
function renderRecommendation(section,params){
 const recommendation=catalog.recommendations?.find(item=>item.id===params.get("recommendation"));
 const number=recommendation?.numbers.includes(params.get("message"))?params.get("message"):null;
 const status=Object.hasOwn(recommendationStatusNames,params.get("status"))?params.get("status"):"";
 const listRoute=recommendationsRoute(number,status);
 if(number)$("crumbs").append(node("span","","/"),anchor("Сообщение "+number,route(number)));
 $("crumbs").append(node("span","","/"),anchor(number?"Рекомендации сообщения "+number:"Журнал рекомендаций",listRoute));
 if(!recommendation){
  document.title="Рекомендация не найдена · СЭДО";
  section.replaceChildren(node("h1","","Рекомендация не найдена"),anchor("Все рекомендации","recommendations=1"));
  return;
 }
 document.title=recommendation.title+" · СЭДО";
 const article=node("article","recommendation-page");
 const info=recommendationInfo(recommendation);
 info.append(recommendationCopy(recommendationRoute(recommendation)));
 article.append(info,node("h1","",recommendation.title));
 const messages=node("div","recommendation-messages");
 messages.append(node("span","","Сообщения"));
 for(const number of recommendation.numbers)messages.append(anchor(number,route(number)));
 article.append(messages);
 appendRecommendationDescription(article,recommendation);
 article.append(node("h2","","Источники"));
 appendRecommendationSources(article,recommendation);
 article.append(node("p","meta","Ссылки на сообщения Telegram доступны участникам закрытой группы."));
 article.append(anchor(number?"← К рекомендациям сообщения "+number:"← В журнал рекомендаций",listRoute,"recommendation-back"));
 section.replaceChildren(article);
}
function appendRecommendations(container,number){
 const recommendations=(catalog.recommendations||[]).filter(r=>r.numbers.includes(number));
 if(!recommendations.length)return;
 container.append(anchor("Рекомендации ("+recommendations.length+")",recommendationsRoute(number),"open message-recommendations-link"));
}
function appendRecommendationList(container,recommendations,number,status){
 for(const recommendation of recommendations){
  const item=node("article","schema-review-item");
  const title=node("h3");
  title.append(recommendationLink(recommendation,number,status));
  const disclosure=node("details","recommendation-text");
  disclosure.append(node("summary","","Текст и источники"));
  appendRecommendationDescription(disclosure,recommendation);
  appendRecommendationSources(disclosure,recommendation);
  item.append(title,recommendationInfo(recommendation),disclosure,recommendationCopy(recommendationRoute(recommendation)));
  container.append(item);
 }
}
function renderRecommendations(section,params){
 const number=params.get("message");
 section.replaceChildren(node("h1","",number?"Рекомендации сообщения "+number:"Журнал рекомендаций"));
 if(number&&messages.has(number))section.append(anchor("← Карточка сообщения "+number,route(number),"recommendation-back"));
 const recommendations=(catalog.recommendations||[]).filter(r=>!number||r.numbers.includes(number));
 if(!recommendations.length){section.append(node("p","","Рекомендаций пока нет."));return}
 section.append(node("p","meta","Ссылки на сообщения Telegram доступны участникам закрытой группы."));
 const filter=node("label","recommendation-filter","Статус");
 const statusSelect=node("select");statusSelect.id="recommendation-status-filter";
 statusSelect.add(new Option("Все статусы",""));
 for(const [value,label] of Object.entries(recommendationStatusNames))statusSelect.add(new Option(label,value));
 statusSelect.value=Object.hasOwn(recommendationStatusNames,params.get("status"))?params.get("status"):"";
 filter.append(statusSelect);
 const controls=node("div","recommendation-list-controls");
 controls.append(filter);
 const copyList=node("div");
 if(number)controls.append(copyList);
 const count=node("p","meta");count.setAttribute("role","status");
 section.append(controls,count);
 const results=node("div",number?"message-recommendations":"recommendation-results");
 section.append(results);
 const table=node("table"),head=node("thead"),header=node("tr"),body=node("tbody");
 for(const label of ["Сообщения","Статус","Дата разъяснения","Источники","Описание рекомендации"]){
  const cell=node("th","",label);cell.scope="col";header.append(cell);
 }
 head.append(header);table.append(head,body);
 if(!number)results.append(table);
 function renderRows(){
  body.replaceChildren();
  const selectedStatus=statusSelect.value;
  const visible=recommendations.filter(r=>!selectedStatus||r.status===selectedStatus);
  count.textContent="Рекомендаций · "+visible.length;
  if(number){
   copyList.replaceChildren(recommendationCopy(recommendationsRoute(number,selectedStatus),"Копировать ссылку на список","Ссылка на список рекомендаций"));
   results.replaceChildren();
   appendRecommendationList(results,visible,number,selectedStatus);
   return;
  }
  for(const recommendation of visible){
   const row=node("tr"),message=node("td"),status=node("td"),dateCell=node("td"),source=node("td"),description=node("td");
   for(const number of recommendation.numbers)message.append(anchor(number,route(number),"recommendation-message-link"));
   status.append(recommendationStatus(recommendation));
   const date=node("time","",recommendationDate(recommendation.date));date.dateTime=recommendation.date;dateCell.append(date);
   appendRecommendationSources(source,recommendation);
   const title=node("h3");
   title.append(recommendationLink(recommendation,null,selectedStatus));
   description.append(title);
   appendRecommendationDescription(description,recommendation);
   description.append(recommendationCopy(recommendationRoute(recommendation)));
   row.append(message,status,dateCell,source,description);body.append(row);
  }
 }
 statusSelect.onchange=()=>{
  history.replaceState(null,"","#"+recommendationsRoute(number,statusSelect.value));
  renderRows();
 };
 renderRows();
}
function schemaExportControl(r){
 if(r.schema_download){const a=node("a","source schema-download","Скачать XSD (ZIP)");a.href=r.schema_download+(r.schema_bundle_sha256?"?v="+r.schema_bundle_sha256.slice(0,16):"");a.download=r.schema_filename;a.title="XSD сообщения и зависимости для локальной валидации XML";if(r.validation_error){const box=node("span");box.append(a,node("span","meta validation-unavailable",r.validation_error));return box}return a}
 return r.schema_export_error?node("span","meta schema-export-unavailable",r.schema_export_error):null;
}
function documentName(r){
 return window.SedoReviewJournal.documentName(r);
}
function editionSources(r){return r.edition_sources||[r]}
function catalogRows(m,env){return [...m.rows,...m.revisions,...m.documents].filter(r=>!env||r.environment===env)}
function appendDocumentHistory(container,source){
 const dateLabel=source.source_type==='manual'?'Дата спецификации при импорте':'Дата в названии документа на сайте СФР';
 container.append(node('p','meta',dateLabel+' · '+date(source.label_date)));
 const revision=catalog.revisions.find(row=>row.revision_id===source.revision_id);
 const changes=source.document_history||catalog.document_histories?.[source.document_sha256]
  ||revision?.document_history||catalog.document_histories?.[revision?.document_sha256]||[];
 if(changes.length){
  const history=node('details','document-change-history');
  history.append(node('summary','','История изменений документа ('+changes.length+')'));
  function renderChanges(){
   if(!history.open)return;
   history.removeEventListener('toggle',renderChanges);
   const url=officialDocumentURL(source)||source.document_download;
   if(url)history.append(external('Источник истории изменений — DOCX',url));
   for(const change of changes){
    const entry=node('div','document-version-entry');
    entry.append(node('p','meta','Версия документа · '+change.version),node('p','meta','Дата изменения · '+change.date),node('p','',change.description));
    history.append(entry);
   }
  }
  history.addEventListener('toggle',renderChanges);
  container.append(history);
 }
 const tables=source.version_tables||revision?.version_tables||[];
 if(!tables.length)return;
 const history=node('section','document-version-history');
 history.append(node('h3','','История версий из DOCX'));
 const url=officialDocumentURL(source)||source.document_download;
 if(url)history.append(external('Источник таблицы версий — DOCX',url));
 for(const table of tables){
  const [headers,...rows]=table;
  if(!headers)continue;
  for(const row of rows){
   const entry=node('div','document-version-entry');
   for(const [index,value] of row.entries())entry.append(node('p','meta',(headers[index]||'Столбец '+(index+1))+' · '+value));
   const versionIndex=headers.findIndex(label=>/верси[ия].*спецификац/i.test(label));
   const publicationIndex=headers.findIndex(label=>/дат[аы].*публикац/i.test(label));
   const publication=row[publicationIndex];
   if(versionIndex>=0&&row[versionIndex]===source.document_version&&publication&&source.label_date&&date(publication)!==date(source.label_date))
    entry.append(node('p','meta version-date-warning',dateLabel+' отличается от даты публикации спецификации в таблице DOCX.'));
   history.append(entry);
  }
 }
 container.append(history);
}
function appendEditionSources(container,r,controls=null,observations=null){
 const list=node("div","edition-sources");
 const grouped=editionSources(r).length>1;
 for(const source of editionSources(r)){
  const item=node("div","edition-source");
  const details=controls?node("details","edition-details"):item;
  if(controls){
   const label=grouped?[source.module,"версия "+(source.document_version||"не указана"),date(source.label_date)].filter(Boolean).join(" · "):"Источники и история";
   details.append(node("summary","",label));
   item.append(details);
  }
  details.append(node("p","meta","Формат описан в спецификации · версия "+(source.document_version||"не указана")));
  appendDocumentHistory(details,source);
  if(source.module)details.append(node("p","meta",source.module));
  const url=officialDocumentURL(source);
  details.append(url?external(documentName(source),url):node("p","meta",documentName(source)));
  if(!source.document_url&&source.manual_source?.label&&source.manual_source.label!==documentName(source))
   details.append(node("p","meta","Источник загрузки · "+source.manual_source.label));
  if(source.document_download){
   if(!controls)item.append(node("br"));
   const downloads=controls&&!grouped?controls:item;
   downloads.append(documentDownload(source));
  }
  if(source.listed_now===false)details.append(node("p","meta","Источник сохранён в истории"));
  const revision=catalog.revisions.find(row=>row.revision_id===source.revision_id)||r;
  appendSchemaOrigin(details,source);
  appendSchemaReview(item,revision);
  if(observations){
   const key=sourceIdentity(source);
   const related=observations.get(key);
   if(related){
    appendDiagnostics(item,related,source);
    observations.delete(key);
   }
  }
  list.append(item);
 }
 container.append(list);return list;
}
function sourceIdentity(row){
 return JSON.stringify([row.document_sha256,officialDocumentURL(row)||row.source]);
}
function appendRegistrySources(panel,rows,represented){
 const sources=new Map();
 for(const row of rows){
  const url=row.source||row.document_url;
  const file=row.document_sha256||row.document_download||[row.document_version,row.label_date];
  const key=JSON.stringify([row.description||row.title,row.source_type,url,file]);
  const previous=sources.get(key);
  const modules=new Set(previous?.modules);
  if(row.module)modules.add(row.module);
  const selected=previous&&previous.listed_now!==false?previous:row;
  sources.set(key,{...selected,modules});
 }
 const entries=[...sources.values()].sort((a,b)=>Number(a.listed_now===false)-Number(b.listed_now===false));
 for(const r of entries){
  const entry=node('section','card registry-source'),module=r.source_type==='module';
  entry.append(node('strong','',module?'Спецификация модуля СФР':'Описание из перечня СФР'));
  if(r.modules.size)entry.append(node('p','meta',[...r.modules].join(' · ')));
  entry.append(node('p','',r.description||r.title));
  const status=r.listed_now===false?'Описание сохранено в истории':'Актуальная запись';
  const details=[status,r.document_version&&'Версия '+r.document_version,r.label_date&&date(r.label_date)];
  entry.append(node('p','meta',details.filter(Boolean).join(' · ')));
  const url=r.source||r.document_url;
  if(entries.length>1&&url)entry.append(node('p','meta',documentName({...r,document_url:url})));
  const key=sourceIdentity(r);
  if(!represented.has(key)){
   if(r.document_download)entry.append(documentDownload(r));
   if(r.document_download&&url)entry.append(document.createTextNode(' · '));
   if(url)entry.append(external(module?'Спецификация модуля СФР ↗':'Открыть официальный перечень ↗',url));
   represented.add(key);
  }
  panel.append(entry);
 }
}
function revisionOrigin(r){const url=officialDocumentURL(r);return url?external("Спецификация СФР ↗",url):node("span","source","Ручная загрузка · "+(r.manual_source?.label||"Файл владельца"))}
function date(s){return s?s.replace(/\.(\d{2})$/,".20$1"):"Дата не указана"}
function title(m,env){
 const revisions=m.revisions.filter(r=>!env||r.environment===env).sort(newestEditionFirst),rows=[...m.rows,...m.documents].filter(r=>!env||r.environment===env);
 const current=revisions.find(r=>r.listed_now!==false);
 const activeSources=current?.edition_sources?.length>1?current.edition_sources.filter(s=>s.listed_now!==false&&s.title).sort(newestEditionFirst):[];
 return activeSources[0]?.title||current?.title||rows.find(r=>r.listed_now!==false)?.title||revisions[0]?.title||rows[0]?.title||[...m.titles][0];
}
function label(r){return editionSources(r).length>1?envNames[r.environment]+" · схема · источников: "+editionSources(r).length:envNames[r.environment]+" · документ "+(r.document_version||"без версии")+" · "+date(r.label_date)+(r.source_type==="manual"?" · Ручная загрузка":"")}
function replacementNotice(m,env,compact=false){
 const options=window.SedoTransitions?.replacements(m.number,catalog,env)||[];if(!options.length)return null;
 const dated=options.every(info=>info.production_retired_at);
 const notice=node("aside","message-transition"+(compact?" compact":""));
 notice.append(node("strong","",dated?(compact?"Заменён в ГИС ЕЦП":"Устаревший тип сообщения · переход на ГИС ЕЦП"):"Новый формат ГИС ЕЦП"));
 if(!compact){
  notice.append(node("p","",options.length>1?"Для сообщения "+m.number+" в ГИС ЕЦП предусмотрены разные типы по назначению. Выберите нужный процесс. При переходе изменилась структура XML: используйте спецификацию выбранного типа.":"Сообщению "+m.number+" соответствует новый тип "+options[0].current+". При переходе изменилась структура XML: используйте спецификацию нового типа."));
 }
 for(const info of options){
  const entry=node("div","transition-option");
  if(!compact||options.length>1)entry.append(node("p","transition-scope",info.scope));
  entry.append(anchor(compact?"Новый тип "+info.current+" →":"Перейти к сообщению "+info.current,route(info.current,env),compact?"replacement-link":"open replacement-link"));
  if(!compact){
   if(info.production_retired_at)entry.append(node("p","meta","По уведомлению СФР в продуктивном контуре приём и отправка прежнего типа прекращены с "+observationDate(info.production_retired_at)+"."));
   entry.append(document.createTextNode(" · "),external("Источник СФР ↗",info.source_url));
  }
  notice.append(entry);
 }
 return notice;
}
function renderMessages(){
 const terms=normalize($("message-query").value.trim()).split(/\s+/).filter(Boolean),env=$("catalog-env").value;
 const candidates=[...messages.values()].filter(m=>{
  const rows=catalogRows(m,env);
  if(!rows.length)return false;
  const text=normalize([m.number,...rows.flatMap(r=>[r.title,r.module,r.description,...editionSources(r).flatMap(s=>[s.title,s.module,(s.document_url||s.document_filename||s.manual_source?.filename)?documentName(s):""])])].join(" "));
  return terms.every(t=>text.includes(t));
 });
 const onlyCurrent=$('catalog-current-only').checked;
 const matches=candidates.filter(m=>!onlyCurrent||!window.SedoTransitions?.isSuperseded(m.number,catalog,env)).sort((a,b)=>Number(b.number===$("message-query").value.trim())-Number(a.number===$("message-query").value.trim())||Number(a.number)-Number(b.number));
 $("messages").replaceChildren();$("count").textContent="Найдено сообщений · "+matches.length+(onlyCurrent&&candidates.length>matches.length?" · Скрыто заменённых · "+(candidates.length-matches.length):"");
 for(const m of matches){
  const card=node("article","card message-card");card.dataset.number=m.number;
  const a=anchor("",route(m.number,env),"message-main");
  a.append(node("span","number",m.number),node("strong","",title(m,env)));
  const modules=[...new Set(catalogRows(m,env).flatMap(r=>[r.module,...editionSources(r).map(s=>s.module)]).filter(Boolean))];
  if(modules.length)a.append(node("span","meta",modules.join(" · ")));
  const badges=node("div","badges");
  for(const e of ["prod","test"])if(catalogRows(m,e).length)badges.append(node("span","badge "+e,envNames[e]));
  const readyCount=m.revisions.filter(r=>r.ready&&(!env||r.environment===env)).length;
  a.append(badges,node("span","meta",readyCount?"Редакций с деревом · "+readyCount:"Документация"));
  card.append(a);const replacement=replacementNotice(m,env,true);if(replacement)card.append(replacement);$("messages").append(card)
 }
 if(!matches.length)$("messages").append(node("p","empty",onlyCurrent&&candidates.length?"Совпадений нет. Снимите флажок «Только актуальные», чтобы показать прежние типы сообщений.":"Совпадений нет. Попробуйте часть номера или названия."));
}
function documentEditionKey(r){
 const sources=editionSources(r);
 if(!r.ready||r.source_type==="manual"||!sources.length)return null;
 const documents=[];
 for(const source of sources){
  const version=sources.length===1?r.document_version:source.document_version;
  const date=sources.length===1?r.label_date:source.label_date;
  if(!source.document_sha256||!version||source.source_type==="manual")return null;
  documents.push(JSON.stringify([sourceIdentity(source),version,date]));
 }
 return JSON.stringify([r.number,r.environment,documents.sort()]);
}
function latestDocumentEditions(revisions,instants=schemaObservationInstants){
 // Keep historical schema IDs in the catalog and journal. Hide only a
 // superseded archive card when a later observation of the same DOCX is known.
 const entries=revisions.map(r=>({r,key:documentEditionKey(r),instant:instants.get(r.revision_id)}));
 const latest=new Map();
 for(const {key,instant} of entries){
  if(key!==null&&instant!=null&&(!latest.has(key)||instant>latest.get(key)))latest.set(key,instant);
 }
 return entries.filter(({r,key,instant})=>r.listed_now!==false||key===null||instant==null||instant===latest.get(key)).map(({r})=>r);
}
function renderVersions(m,env){
 const section=$("versions");section.replaceChildren(node("h1","","Сообщение "+m.number),node("p","",title(m,env)));
 const replacement=replacementNotice(m,env);if(replacement)section.append(replacement);
 const actions=node("div","message-actions");
 const ready=m.revisions.filter(r=>r.ready);
 if(ready.length>=2){const pair=comparisonDefaults(m);actions.append(anchor("Сравнить редакции",comparisonRoute(m.number,pair.left,pair.right),"open"))}
 appendRelatedComparisons(actions,m,env);
 actions.append(anchor("Журнал сообщения",updatesRoute(m.number,env),"message-updates"));
 section.append(actions);
 appendRecommendations(actions,m.number);
 if(catalog.message_flows)SedoFlows.appendLinks(section,m.number,env);
 const grid=node("div","versions-grid");section.append(grid);
 for(const e of ["prod","test"]){
  const panel=node("div","version-panel");panel.append(node("h2","",envNames[e]+" контур"));grid.append(panel);
  const revisions=m.revisions.filter(r=>r.environment===e).sort(newestEditionFirst);
  const represented=new Set(revisions.flatMap(r=>editionSources(r).map(sourceIdentity)));
  const documents=m.documents.filter(r=>r.environment===e);
  const observations=new Map();
  for(const source of documents){
   const key=sourceIdentity(source);
   if(!observations.has(key))observations.set(key,[]);
   observations.get(key).push(source);
  }
  const rows=m.rows.filter(r=>r.environment===e);
  for(const key of observations.keys())represented.add(key);
  if(revisions.length){
   const archived=revisions.filter(r=>r.listed_now===false&&r.source_type!=="manual");
   const archive=node("details","edition-archive");
   archive.append(node("summary","","Архив редакций ("+archived.length+")"));
   for(const r of revisions){
    const card=node("div","card");
    const heading=node("div","edition-heading");
    const grouped=editionSources(r).length>1;
    heading.append(node("strong","",grouped?"Редакция схемы · источников: "+editionSources(r).length:"Версия документа "+(r.document_version||"не указана")));
    if(!grouped&&r.label_date)heading.append(node("span","meta",date(r.label_date)));
    if(r.source_type==="manual")heading.append(node("span","badge","Ручная загрузка"));
    card.append(heading);
    const controls=node("div","edition-controls");
    if(r.ready)controls.append(anchor("Открыть дерево",route(m.number,e,r.revision_id),"open"));
    else card.append(node("p","",r.status==="document_only"?"DOCX сохранён. Схема XSD не загружена.":"Дерево тегов ожидает проверки"));
    if(r.validation_download)controls.append(anchor('Проверить XML локально',route(m.number,e,r.revision_id)+'&validate=1','open validation-link'));
    const schemaControl=schemaExportControl(r);if(schemaControl)controls.append(schemaControl);
    card.append(controls);
    appendEditionSources(card,r,controls,observations);
    if(archived.includes(r)&&archived.length<revisions.length)archive.append(card);
    else{
     if(archived.includes(r))heading.append(node("span","badge","Архив"));
     panel.append(card);
    }
   }
   if(archived.length&&archived.length<revisions.length)panel.append(archive);
  }else{
   if(rows.length||!documents.length)panel.append(node("p","",rows.length?"Доступно описание в перечне сообщений. Дерево схемы пока не сопоставлено.":"В собранных источниках этого контура сообщение не найдено."));
  }
  appendRegistrySources(panel,rows,represented);
  for(const related of observations.values()){
   const source=related.find(row=>row.listed_now!==false)||related[0];
   const card=node("div","card document-source");
   card.append(node("strong","","Спецификация без дерева XSD"));
   appendDiagnostics(card,related,source);
   appendEditionSources(card,source);panel.append(card);
  }
 }
}
function appendDiagnostics(container,observations,source){
 const rendered=new Set();
 for(const observation of observations){
  const detail=observation.schema_diagnostic;
  const historical=observation.listed_now===false;
  const key=JSON.stringify([observation.schema_reason,detail?.code,detail?.root,detail?.namespace,
   detail?.declared_namespace,historical]);
  if(rendered.has(key))continue;
  rendered.add(key);
  let prefix="";
  if(historical&&source.listed_now!==false)prefix="Архивное наблюдение · ";
  if(!historical&&source.listed_now===false)prefix="Текущая публикация · ";
  const diagnostic=detail?renderSchemaDiagnostic(observation,prefix):node("p","",prefix+observation.schema_reason);
  container.append(diagnostic);
 }
}
function renderSchemaDiagnostic(source,prefix=""){
 const unspecified=source.schema_diagnostic?.code==='module_binding_unmatched'&&
  source.schema_diagnostic.declared_namespace===null;
 const qname=source.namespace?'{' + source.namespace + '}' + source.root:
  source.root+(unspecified?' (пространство имён не указано)':' (без пространства имён)');
 const paragraph=node("p","schema-diagnostic");
 if(prefix)paragraph.append(document.createTextNode(prefix));
 paragraph.append(node("code","",qname),document.createTextNode(" — "+source.schema_reason));
 return paragraph;
}
function editionUrl(revision,field){return 'editions/'+revision.revision_id+'.html'+(revision.viewer_sha256?'?v='+revision.viewer_sha256.slice(0,16):'')+(field?'#'+new URLSearchParams({field}):'')}
function openValidationField(revision,path){
 const p=new URLSearchParams(location.hash.slice(1));
 if(p.get('message')!==revision.number||p.get('env')!==revision.environment||p.get('rev')!==revision.revision_id)return;
 p.set('field',path);history.replaceState(null,'','#'+p);
 const frame=$('frame');frame.src=editionUrl(revision,path);
 frame.contentWindow.postMessage?.({type:'sedo-select-field',revision:revision.revision_id,path},new URL(location.href).origin);
 frame.setAttribute('data-field',path);frame.scrollIntoView?.({block:'start',behavior:'smooth'});
}
let loadedRevision=null;
function renderRoute(){
 $("flows").hidden=true;
 $("flows-link").hidden=!catalog.message_flows;
 window.SedoValidator?.dispose();
 const journal=document.getElementById("review-journal");if(journal)journal.hidden=true;
 const recommendations=document.getElementById("recommendation-journal");if(recommendations)recommendations.hidden=true;
 const p=new URLSearchParams(location.hash.slice(1)),number=p.get("message"),env=p.get("env"),rev=p.get("rev"),field=p.get("field");
 for(const id of ["catalog","versions","viewer","comparison","updates","import-help","error"])$(id).hidden=true;
 $("crumbs").replaceChildren(anchor("Все сообщения",""));
 if(p.has("flows")&&catalog.message_flows){
  $("flows").hidden=false;
  $("crumbs").append(node("span","","/"),node("span","","Схема взаимодействия"));
  document.title="Схема взаимодействия · СЭДО";
  SedoFlows.mount($("flows"),p);
  return;
 }
 if(p.has("remarks")){
  let section=document.getElementById("review-journal");
  if(!section){section=node("section");section.id="review-journal";$("versions").after(section)}
  section.hidden=false;$("crumbs").append(node("span","","/"),node("span","","Журнал замечаний"));
  document.title="Журнал замечаний · СЭДО";window.SedoReviewJournal.mount(section,catalog,p);return;
 }
 if(p.has("recommendations")||p.has("recommendation")){
  let section=recommendations;
  if(!section){section=node("section");section.id="recommendation-journal";$("versions").after(section)}
  section.hidden=false;
  window.scrollTo?.(0,0);
  if(p.has("recommendation")){renderRecommendation(section,p);return}
  if(number){
   if(messages.has(number))$("crumbs").append(node("span","","/"),anchor("Сообщение "+number,route(number)));
   $("crumbs").append(node("span","","/"),node("span","","Рекомендации"));
  }else $("crumbs").append(node("span","","/"),node("span","","Журнал рекомендаций"));
  document.title=(number?"Рекомендации сообщения "+number:"Журнал рекомендаций")+" · СЭДО";renderRecommendations(section,p);return;
 }
 if(p.has("import")){$("import-help").hidden=false;document.title="Ручная загрузка · СЭДО";return}
 if(p.has("updates")){$("updates").hidden=false;$("crumbs").append(node("span","","/"),node("span","","Журнал обновлений"));document.title="Журнал обновлений · СЭДО";renderUpdates(p);return}
 if(!number){document.title="Справочник СЭДО";$("catalog").hidden=false;renderMessages();return}
 const revoked=catalog.revoked_revisions?.find(r=>r.number===number&&r.revision_id===rev&&r.environment===env);
 if(revoked){
  document.title="Редакция отозвана · СЭДО";$("error").hidden=false;
  $("error").replaceChildren(node("h1","","Редакция отозвана"),node("p","",revoked.schema_reason),
   documentDownload(revoked),anchor("Посмотреть доступные редакции",route(number,env)));
  return;
 }
 const m=messages.get(number);
 if(!m){document.title="Сообщение не найдено · СЭДО";$("error").hidden=false;$("error").replaceChildren(node("h1","","Сообщение не найдено"),node("p","","Выберите сообщение из каталога."));return}
 $("crumbs").append(node("span","","/"),anchor(number,route(number,env)));
 if(p.has("compare")){$("comparison").hidden=false;$("crumbs").append(node("span","","/"),node("span","","Сравнение"));document.title="Сравнение СЭДО "+number;renderComparison(m,p);return}
 if(!rev){document.title="Сообщение "+number+" · СЭДО";$("versions").hidden=false;renderVersions(m,env);window.scrollTo?.(0,0);return}
 const r=catalog.revisions.find(r=>r.number===number&&r.revision_id===rev&&r.environment===env);
 if(!r||!r.ready){document.title="Редакция недоступна · СЭДО";$("error").hidden=false;$("error").replaceChildren(node("h1","","Редакция недоступна"),anchor("Посмотреть доступные редакции",route(number,env)));return}
 $("viewer").hidden=false;$("crumbs").append(node("span","","/"),node("span","",label(r)));
 const warning=$("viewer-replacement");if(warning){warning.replaceChildren();if(catalog.message_flows)SedoFlows.appendLinks(warning,number,env,true);const replacement=replacementNotice(m,env);if(replacement)warning.append(replacement);appendRelatedComparisons(warning,m,env)}
 $("view-title").textContent="Сообщение "+number;$("view-desc").textContent=r.title;
 const grouped=editionSources(r).length>1;
 const documentURL=officialDocumentURL(r);
 $("doc-source").hidden=!documentURL||grouped;if(documentURL){$("doc-source").href=documentURL;$("doc-source").textContent="Источник версии: "+documentName(r);}
 $("manual-source").hidden=r.source_type!=="manual";$("manual-source").textContent="Ручная загрузка · "+(r.manual_source?.label||"Файл владельца");
 $("doc-download").href=r.document_download;$("doc-download").download=r.document_filename;
 $("doc-download").hidden=grouped;
 document.getElementById("xsd-from-viewer")?.remove();const schemaControl=schemaExportControl(r);if(schemaControl){schemaControl.id="xsd-from-viewer";$("doc-download").after(schemaControl)}
 document.getElementById('validate-from-viewer')?.remove();
 let validationHost=$('validation-host');if(!validationHost){validationHost=node('div','validation-host');validationHost.id='validation-host';$('frame').before(validationHost)}
 if(r.validation_download){const button=node('button','open validation-open','Проверить XML локально');button.id='validate-from-viewer';button.type='button';button.onclick=()=>window.SedoValidator?.mount(r,validationHost,path=>openValidationField(r,path));$('doc-download').after(button);if(p.has('validate'))button.onclick()}
 let sourceBox=$("viewer-sources");if(!sourceBox){sourceBox=node("div","viewer-sources");sourceBox.id="viewer-sources";$("frame").before(sourceBox)}
 sourceBox.replaceChildren();sourceBox.hidden=false;
  if(grouped){sourceBox.append(node("h2","","Источники этой схемы"));appendEditionSources(sourceBox,r)}
  else{appendDocumentHistory(sourceBox,r);appendSchemaOrigin(sourceBox,r);appendSchemaReview(sourceBox,r)}
  appendRecommendations(sourceBox,number);
 document.getElementById("compare-from-viewer")?.remove();
 const pair=comparisonDefaults(m),other=m.revisions.find(x=>x.ready&&x.revision_id!==(r.display_revision_id||rev));
 if(other){const link=anchor("Сравнить с другой редакцией",comparisonRoute(number,rev,pair.right===(r.display_revision_id||rev)?other.revision_id:pair.right),"source");link.id="compare-from-viewer";$("doc-source").after(link)}
 const select=$("revision-switch");select.replaceChildren();
 const choices=m.revisions.filter(row=>row.ready);
 setRevisionOptions(select,choices,r,x=>{
  const duplicates=choices.filter(y=>label(y)===label(x)).length>1;
  return label(x)+(duplicates?' · '+x.revision_id.slice(0,8):'');
 });
 select.onchange=()=>{const x=choices.find(row=>row.revision_id===select.value);if(x)go(number,x.environment,x.revision_id)};
 const src=editionUrl(r,field);
 if(loadedRevision!==rev||$("frame").getAttribute("src")!==src){$("frame").src=src;loadedRevision=rev}
 document.title="СЭДО "+number+" · "+label(r);
}
window.addEventListener("message",e=>{
 const p=new URLSearchParams(location.hash.slice(1));
 if(e.source!==$("frame").contentWindow||e.data?.type!=="sedo-field"||e.data.revision!==p.get("rev")||(e.data.path!==null&&typeof e.data.path!=="string"))return;
 if(e.data.path===null)p.delete("field");else p.set("field",e.data.path);
 history.replaceState(null,"","#"+p);
 // Keep parent routing in sync without reloading the embedded field viewer.
 if(e.data.path===null)$("frame").removeAttribute("data-field");else $("frame").setAttribute("data-field",e.data.path);
});
$("message-query").oninput=renderMessages;$("catalog-env").onchange=renderMessages;$("catalog-current-only").checked=true;$("catalog-current-only").onchange=renderMessages;
window.addEventListener("hashchange",renderRoute);
renderRoute();

