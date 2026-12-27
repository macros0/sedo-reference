"use strict"

const SedoFlows = (() => {
 const data = window.SEDO_CATALOG.message_flows
 const scenarios = data?.scenarios || []

 function flowHash(scenario, env, message, old = false) {
  const params = new URLSearchParams({flows: "1", scenario, env})
  if (message) params.set("message", message)
  if (old) params.set("old", "1")
  return params.toString()
 }

 function includes(scenario, number, contour) {
  return scenario.branches.some(branch => branch.steps.some(step =>
   step.message === number || contour.previous[step.message]?.includes(number)))
 }

 function appendLinks(parent, number, env, compact = false) {
  const available = env ? [env] : Object.keys(data.contours)
  const links = node("div", "flow-links")
  for (const scenario of scenarios) {
   const selected = available.find(key => includes(scenario, number, data.contours[key]))
   if (!selected) continue
   const contour = data.contours[selected]
   const hash = flowHash(scenario.id, selected, number, contour.old.includes(number))
   const link = anchor(scenario.title, hash)
   if (!compact) {
    const branch = scenario.branches.find(b => b.steps.some(s => s.message === number))
    if (branch) {
     const preview = node("span", "flow-preview")
     branch.steps.forEach((s, i) => {
      if (i) preview.append(" → ")
      preview.append(node(s.message === number ? "strong" : "span", "", s.message))
     })
     link.append(preview)
    }
   }
   links.append(link)
  }
  if (links.childNodes.length) {
   links.prepend(node("strong", "", "Схема взаимодействия"))
   parent.append(links)
  }
 }

 function control(label, element) {
  const wrapper = node("label", "", label)
  wrapper.append(element)
  return wrapper
 }

 function choice(label, options) {
  const select = node("select")
  for (const [value, text] of options) select.add(new Option(text, value))
  return control(label, select)
 }

 function toggle(label, checked) {
  const input = node("input")
  input.type = "checkbox"
  input.checked = checked
  const wrapper = control(label, input)
  wrapper.className = "journal-toggle"
  return wrapper
 }

 function action(text, handler) {
  const button = node("button", "swap", text)
  button.type = "button"
  button.onclick = handler
  return button
 }

 function details(text) {
  const box = node("details")
  box.append(node("summary", "", text))
  return box
 }

 function currentRows(number, env) {
  return catalogRows(messages.get(number), env).filter(r => r.listed_now !== false || r.source_type === "manual")
 }

 function sources(number, env, findings) {
  const rows = currentRows(number, env)
  const revisions = rows.filter(r => r.revision_id).sort(newestEditionFirst)
  const box = details("Редакции и источники")
  const seen = new Set()
  for (const row of [...revisions, ...rows.filter(r => !r.revision_id)]) {
   for (const source of editionSources(row)) {
    if (source.listed_now === false && source.source_type !== "manual") continue
    const key = sourceIdentity(source)
    if (seen.has(key)) continue
    seen.add(key)
    const line = node("div", "flow-source")
    line.append(node("span", "", [source.module, source.document_version, source.label_date].filter(Boolean).join(" · ")))
    if (source.document_download) line.append(documentDownload(source))
    if (officialDocumentURL(source)) line.append(external("СФР ↗", officialDocumentURL(source)))
    box.append(line)
   }
  }
  for (const revision of revisions) {
   const line = node("div", "flow-source")
   if (revision.ready) line.append(anchor("Дерево XML · " + label(revision), route(number, env, revision.revision_id)))
   appendSchemaOrigin(line, revision)
   box.append(line)
  }
  if (!revisions.some(r => r.ready)) box.append(node("p", "", "Доступна документация"))
  const links = node("div", "flow-actions")
  appendRecommendations(links, number)
  if (findings.has(number)) links.append(anchor("Замечания", new URLSearchParams({remarks: "1", number, env})))
  if (links.childNodes.length) box.append(links)
  return box
 }

 function review(number, env, reasons) {
  const box = node("aside", "flow-review")
  box.append(node("strong", "", "Требуется проверка схемы"), node("p", "", reasons.join(" · ")))
  const revisions = messages.get(number).revisions.filter(r => r.ready && r.environment === env).sort(newestEditionFirst)
  if (revisions.length > 1) {
   box.append(anchor("Сравнить редакции", comparisonRoute(number, revisions[1].revision_id, revisions[0].revision_id)))
  } else {
   box.append(anchor("Журнал сообщения", updatesRoute(number, env)))
  }
  return box
 }

 function draw(scenario, env, selected, onlyCurrent, explain, findings) {
  const contour = data.contours[env]
  const active = new Set(contour.active)
  const section = node("article", "flow-scenario")
  section.append(node("h2", "", scenario.title), node("p", "flow-env", envNames[env] + " контур"))
  for (const branch of scenario.branches) {
   const block = node("section", "flow-branch")
   block.append(node("h3", "", branch.title))
   const actors = node("div", "flow-actors")
   actors.append(node("span", "", branch.actor), node("span", "", "СФР"))
   block.append(actors)
   for (const step of branch.steps) {
    const number = step.message
    if (!active.has(number)) {
     block.append(node("p", "flow-review", "Тип " + number + " отсутствует в текущих источниках"))
     continue
    }
    const outgoing = step.direction === "to_sfr"
    const row = node("div", "flow-step" + (outgoing ? " outgoing" : " incoming"))
    const actor = step.actor || branch.actor
    const direction = outgoing ? actor + " → СФР" : "СФР → " + actor
    const line = node("div", "flow-caption")
    const link = anchor(number, route(number, env), "flow-number")
    link.setAttribute("aria-label", number + " · " + direction)
    if (selected === number) link.setAttribute("aria-current", "true")
    const name = title(messages.get(number), env)
    line.append(link, node("span", "", name))
    if (!onlyCurrent) {
     for (const old of contour.previous[number] || []) {
      const previous = anchor("Ранее " + old, route(old, env), "flow-old")
      if (selected === old) previous.setAttribute("aria-current", "true")
      line.append(previous)
      const pair = SedoTransitions.replacements(old, catalog, env).find(p => p.current === number)
      if (pair?.production_retired_at && env === "prod") {
       line.append(node("span", "meta", "Обмен прекращён " + observationDate(pair.production_retired_at)))
      }
      if (pair?.source_url) line.append(external("Переход на ЕЦП ↗", pair.source_url))
     }
    }
    row.append(line)
    if (step.actor) row.append(node("span", "meta", direction))
    if (step.note && explain && !normalize(name).includes(normalize(step.note))) {
     row.append(node("p", "flow-note", step.note))
    }
    const arrow = node("div", "flow-arrow")
    arrow.setAttribute("aria-hidden", "true")
    row.append(arrow)
    for (const n of [number, ...(contour.previous[number] || [])]) {
     if (contour.changes[n]) row.append(review(n, env, contour.changes[n]))
    }
    row.append(sources(number, env, findings))
    block.append(row)
   }
   section.append(block)
  }
  if (explain) {
   const notes = node("aside", "flow-notes")
   for (const text of scenario.notes) notes.append(node("p", "", text))
   const rec = catalog.recommendations?.find(r => r.id === scenario.recommendation)
   if (rec) notes.append(recommendationLink(rec))
   section.append(notes)
  }
  return section
 }

 function coverage(env) {
  const c = data.contours[env]
  const box = details("Покрытие схемы · " + c.covered.length + " из " + c.active.length)
  box.append(node("p", "", "Основных номеров — " + (c.active.length - c.old.length) +
   " · Прежних — " + c.old.length + " · Без сценария — " + c.unassigned.length))
  if (c.missing.length) box.append(node("p", "flow-review", "В текущих источниках отсутствуют " + c.missing.join(", ")))
  for (const [number, reasons] of Object.entries(c.changes)) {
   const line = node("p")
   line.append(anchor(number, route(number, env)), " · " + reasons.join(" · "))
   box.append(line)
  }
  return box
 }

 function mount(parent, params) {
  const env = params.get("env") === "test" ? "test" : "prod"
  const contour = data.contours[env]
  const selected = params.get("message")
  const scenario = scenarios.find(s => s.id === params.get("scenario")) ||
   scenarios.find(s => includes(s, selected, contour)) || scenarios[0]
  const controls = node("div", "flow-controls")
  const chooseEnv = choice("Контур", Object.entries(envNames))
  const chooseScenario = choice("Сценарий", scenarios.map(s => [s.id, s.title]))
  const query = node("input")
  query.type = "search"
  query.placeholder = "Номер или название"
  controls.append(chooseEnv, chooseScenario, control("Поиск по всем сценариям", query))
  const envInput = chooseEnv.querySelector("select")
  const scenarioInput = chooseScenario.querySelector("select")
  envInput.value = env
  scenarioInput.value = scenario.id
  const flags = node("div", "flow-actions")
  const current = toggle("Только актуальные", !params.has("old") && !contour.old.includes(selected))
  const explain = toggle("Показать пояснения", !params.has("brief"))
  const onlyCurrent = current.querySelector("input")
  const showNotes = explain.querySelector("input")
  const results = node("div", "flow-results")
  const content = node("div", "flow-content")
  const findings = new Set(SedoReviewJournal.filter(SedoReviewJournal.collect(catalog), "", env).map(r => r.revision.number))
  function hash(id, key, number) {
   const p = new URLSearchParams(flowHash(id, key, number, !onlyCurrent.checked))
   if (!showNotes.checked) p.set("brief", "1")
   return p.toString()
  }
  function search() {
   results.replaceChildren()
   const term = normalize(query.value.trim())
   if (!term) return
   const ordered = [...contour.active].sort((a,b) => Number(b === term) - Number(a === term))
   for (const n of ordered) {
    if (onlyCurrent.checked && contour.old.includes(n)) continue
    const name = title(messages.get(n), env)
    if (!normalize(n + " " + name).includes(term)) continue
    const matches = scenarios.filter(s => includes(s, n, contour))
    for (const match of matches) {
     results.append(anchor(n + " · " + name + " · " + match.title, hash(match.id, env, n)))
    }
    if (!matches.length) results.append(anchor(n + " · " + name, route(n, env)))
   }
   if (!results.childNodes.length) results.append(node("p", "", "Совпадений нет"))
  }
  function render() {
   const focus = onlyCurrent.checked && contour.old.includes(selected) ? null : selected
   content.replaceChildren(draw(scenario, env, focus, onlyCurrent.checked, showNotes.checked, findings))
   history.replaceState(null, "", "#" + hash(scenario.id, env, focus))
   flags.querySelector(".recommendation-copy")?.remove()
   flags.append(recommendationCopy(location.hash.slice(1), "Копировать ссылку", "Ссылка на схему"))
   search()
  }
  function print(all) {
   const pages = node("div", "flow-print")
   for (const item of all ? scenarios : [scenario]) {
    pages.append(draw(item, env, null, onlyCurrent.checked, showNotes.checked, findings))
   }
   parent.append(pages)
   window.addEventListener("afterprint", () => pages.remove(), {once: true})
   window.print()
  }
  flags.append(current, explain, action("Печать сценария", () => print(false)), action("Печать всех схем", () => print(true)))
  parent.replaceChildren(node("h1", "", "Схема взаимодействия"), controls, flags, coverage(env), results, content)
  if (contour.unassigned.length) {
   const pending = node("aside", "flow-review")
   pending.append(node("h2", "", "Новые сообщения — требуется определить сценарий"))
   for (const n of contour.unassigned) pending.append(anchor(n + " · " + title(messages.get(n), env), route(n, env)))
   content.before(pending)
  }
  scenarioInput.onchange = () => { location.hash = hash(scenarioInput.value, env) }
  envInput.onchange = () => { location.hash = hash(scenario.id, envInput.value, selected) }
  onlyCurrent.onchange = showNotes.onchange = render
  query.oninput = search
  results.onclick = event => {
   if (event.target.hash === location.hash) {
    query.value = ""
    search()
    content.querySelector('[aria-current="true"]')?.scrollIntoView({block: "center"})
   }
  }
  render()
  const target = content.querySelector('[aria-current="true"]')
  if (target) target.scrollIntoView({block: "center"})
  else window.scrollTo(0, 0)
 }
 return {mount, appendLinks}
})()
