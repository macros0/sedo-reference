"use strict";
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{Worker}=require('node:worker_threads'),{webcrypto}=require('node:crypto');
const root=path.resolve(__dirname,'..'),read=n=>fs.readFileSync(path.join(root,n),'utf8');
assert.ok(fs.existsSync(path.join(root,'web/validation-worker.js')),'browser-local XSD worker is not implemented');
const core=require('../web/validation-core.js');
const main='<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:c="urn:codes"><xs:import namespace="urn:codes" schemaLocation="schemas/codes.xsd"/><xs:element name="request"><xs:complexType><xs:sequence><xs:element name="code" type="c:Code"/></xs:sequence></xs:complexType></xs:element><xs:element name="other" type="xs:string"/></xs:schema>';
const dep='<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:codes"><xs:simpleType name="Code"><xs:restriction base="xs:string"><xs:length value="3"/><xs:pattern value="[А-ЯA-Z]+"/></xs:restriction></xs:simpleType></xs:schema>';
const pack={format:1,number:'42',environment:'prod',revision_id:'a'.repeat(64),root:'request',namespace:'',entrypoint:'message.xsd',fields:['request','request/code'],field_namespaces:[[''],['']],files:{'message.xsd':Buffer.from(main).toString('base64'),'schemas/codes.xsd':Buffer.from(dep).toString('base64')}};
const engine=read('web/vendor/xmllint/xmllint-browser.mjs').split(';(function initWorker()')[0];
const workerSource=`const {parentPort}=require('node:worker_threads');self=globalThis;self.postMessage=data=>parentPort.postMessage(data);parentPort.on('message',data=>self.onmessage({data}));self.SEDO_WASM=new Uint8Array(${JSON.stringify([...fs.readFileSync(path.join(root,'web/vendor/xmllint/xmllint.wasm'))])});\n${engine}\n${read('web/validation-core.js')}\n${read('web/validation-paths.js')}\n${read('web/validation-worker.js')}`;
async function validate(xml,custom=pack,source){const w=new Worker(workerSource,{eval:true});try{return await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('worker timed out')),15000);w.on('message',x=>{clearTimeout(timer);resolve(x)});w.on('error',reject);w.postMessage({bytes:typeof xml==='string'?new TextEncoder().encode(xml):xml,pack:custom,source})})}finally{await w.terminate()}}
async function validationScopes(prefix){
 const fixture=require('node:child_process').spawnSync(process.env.SEDO_PYTHON||'python',
  ['-B','tests/typed_fixed_fixture.py','--validation-scopes',prefix],{cwd:root,encoding:'utf8',env:{...process.env,PYTHONPATH:root}});
 assert.equal(fixture.status,0,fixture.stderr);
 for(const [name,{pack,cases}] of Object.entries(JSON.parse(fixture.stdout))){
  const alternatives=[pack];
  if(name.startsWith('contextual-')){
   const legacy={...pack};
   delete legacy.document_value_probes;
   alternatives.push(legacy);
  }
  for(const version of alternatives)for(const [xml,location,reason] of cases){
   const result=await validate(xml,version);
   assert.equal(result.runtime,undefined,name+' '+JSON.stringify(result));
   assert.equal(result.valid,!location,xml+' '+JSON.stringify(result));
   if(location){
    const expectedLine=location.includes('/repeat/')?3:location==='/request'||location.startsWith('/request/@')?1:2;
    assert.ok(result.errors.some(error=>error.message.includes(reason)&&error.line===expectedLine
     &&error.locations.some(candidate=>candidate.path===location)),
     name+' '+JSON.stringify(result));
   }
  }
 }
}
(async()=>{
 const scoped=process.argv.find(arg=>arg.startsWith('--validation-scopes'));
 if(scoped){await validationScopes(scoped.split('=')[1]||'');return}
 const arbitrary={...pack,files:{'message.xsd':Buffer.from('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="request" type="xs:string"/></xs:schema>').toString('base64')}};
 for(const encoding of ['windows-1251','cp1251']){
  const xml=value=>Buffer.concat([
   Buffer.from(`<?xml version="1.0" encoding="${encoding}"?><request>`),
   Buffer.from(value),Buffer.from('</request>'),
  ]);
  assert.equal((await validate(xml([0xc0,0xc1,0xc2]),arbitrary)).valid,true,encoding);
  const invalid=xml([0x98]);
  assert.throws(()=>core.inspectBytes(invalid),/Некорректные байты/,encoding);
  const result=await validate(invalid,arbitrary);
  assert.equal(result.valid,false,encoding);
  assert.equal(result.runtime,true,encoding);
  assert.match(result.errors[0].message,/Некорректные байты/);
 }
 const oldId=require('./fixtures/document-id-format-1.json');
 const legacyIdResult=await validate('<request><record><value>x</value></record></request>',oldId);
 assert.equal(legacyIdResult.runtime,true,JSON.stringify(legacyIdResult));
 assert.match(legacyIdResult.errors[0].message,/отсутствуют профили ID/);
 const annotatedSchema=[
  '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:m="urn:metadata">',
  `<xs:element name="request" m:note="use type='xs:ID' here" m:base="xs:ID" type="xs:string"/>`,
  '</xs:schema>',
 ].join('\r\n');
 const annotatedPack={...pack,files:{'message.xsd':Buffer.from(annotatedSchema).toString('base64')}};
 const annotated=await validate('<request>text</request>',annotatedPack);
 assert.equal(annotated.runtime,undefined,JSON.stringify(annotated));
 assert.equal(annotated.valid,true,JSON.stringify(annotated));
 if(process.argv.includes('--legacy-id'))return;
 await validationScopes('');
 const warningSchema='<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:warning" elementFormDefault="qualified"><xs:element name="request"><xs:complexType><xs:sequence><xs:element name="row" type="xs:int" maxOccurs="unbounded"/><xs:element name="total" type="xs:int"/></xs:sequence></xs:complexType></xs:element></xs:schema>';
 const warningPack={...pack,namespace:'urn:warning',fields:['request','request/row','request/total'],field_namespaces:[['urn:warning'],['urn:warning'],['urn:warning']],files:{'message.xsd':Buffer.from(warningSchema).toString('base64')}};
 for(const count of [1,31,1200])for(const [total,valid] of [['1',true],['bad',false]]){
  const xml='<m:request xmlns:m="urn:warning">\n'+Array(count).fill('<m:row xmlns="relative">1</m:row>').join('\n')+'\n<m:total>'+total+'</m:total></m:request>';
  const result=await validate(xml,warningPack);
  assert.equal(result.valid,valid,JSON.stringify(result));
  assert.equal(result.runtime,undefined);
  assert.equal(result.errors.length,valid?0:1,'warnings must not occupy the error list');
  assert.equal(result.diagnosticsTruncated,false,'warnings must not exhaust the diagnostic byte budget');
  if(!valid)assert.match(result.errors[0].message,/total.*bad/,'the actual datatype violation stays visible');
 }
 const typedFixture=require('node:child_process').spawnSync(process.env.SEDO_PYTHON||'python',['tests/typed_fixed_fixture.py'],{cwd:root,encoding:'utf8',env:{...process.env,PYTHONPATH:root}});
 assert.equal(typedFixture.status,0,typedFixture.stderr);
 const typed=JSON.parse(typedFixture.stdout);
 const crossBranchPack=typed.attributes['cross-branch-lists'].pack;
 core.checkPack(crossBranchPack,crossBranchPack);
 const durationPack=typed.attributes.duration.pack;
 core.checkPack(durationPack,durationPack);
 const legacy=require('./fixtures/typed-fixed-format-1.json');
 core.checkPack(legacy.pack,legacy.pack);
 for(const [xml,valid] of legacy.cases){
  const result=await validate(xml,legacy.pack);
  assert.equal(result.runtime,undefined,JSON.stringify(result));
  assert.equal(result.valid,valid,xml+' '+JSON.stringify(result));
 }
 const actual701=JSON.parse(require('node:zlib').gunzipSync(fs.readFileSync(path.join(process.env.SEDO_TEST_SITE||path.join(root,'site'),'schemas/bf8b73ced84609142e11520ec244a8e822c1071f61521ccbbd4bacd3a317be6a.validation.json.gz'))));
 for(const warning of ['', ' xmlns="relative-name"'])for(const [value,valid] of [['true',true],['1',true],['false',false],['0',false]]){
  const xml='<m:restrictionResponse xmlns:m="'+actual701.namespace+'"'+warning+'><m:responseOn>00000000-0000-0000-0000-000000000000</m:responseOn><m:notIdentified>'+value+'</m:notIdentified></m:restrictionResponse>';
  const result=await validate(xml,actual701);assert.equal(result.valid,valid,xml+' '+JSON.stringify(result));
  const independent=await validate(xml.replace('00000000-0000-0000-0000-000000000000','invalid-guid'),actual701);
  assert.equal(independent.valid,false);assert.ok(independent.errors.some(error=>/pattern/.test(error.message)),JSON.stringify(independent));
 }
 for(const [xml,valid] of typed.cases){
  const result=await validate(xml,typed.pack);
  assert.equal(result.valid,valid,xml+' '+JSON.stringify(result));
  assert.equal(result.runtime,undefined);
  if(!valid&&(/<utc>|<pattern>1\.0<\/pattern>/.test(xml)))
   assert.ok(result.errors.some(error=>/pattern/.test(error.message)),JSON.stringify(result));
  if(!valid&&xml.includes('<instant>'))
   assert.ok(result.errors.some(error=>/Element 'instant': .*does not match the fixed value constraint/.test(error.message)),JSON.stringify(result));
  if(!valid&&xml.includes('<decimal>2</decimal>'))
   assert.ok(result.errors.some(error=>/Element 'decimal': .*does not match the fixed value constraint/.test(error.message)),JSON.stringify(result));
 }
 for(const [value,valid] of [['true',true],['1',true],[' 1 ',true],['',true],['false',false],['0',false],['yes',false]]){
  const xml='<restrictionResponse xmlns="'+actual701.namespace+'"><responseOn>00000000-0000-0000-0000-000000000000</responseOn>\n<notIdentified>'+value+'</notIdentified></restrictionResponse>';
  const result=await validate(xml,actual701);
  assert.equal(result.valid,valid,value+' in 701: '+JSON.stringify(result));
  if(!valid)assert.equal(result.errors[0].line,2);
 }
 const namespaceCase=require('./fixtures/namespace-candidates.cjs').namespaceCandidates({...pack,namespace:'urn:r'});
 for(const xml of namespaceCase.examples){
  const result=await validate(xml,namespaceCase.pack);
  assert.equal(result.valid,false);
  assert.equal(result.errors.length,1);
  assert.equal(result.errors[0].ambiguous,true,'both namespace contexts must survive the WASM diagnostic');
  assert.deepEqual(result.errors[0].locations.map(l=>l.field).sort(),[0,2]);
 }
 for(const compositor of ['all','sequence']){
  const schema='<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="request"><xs:complexType><xs:'+compositor+'><xs:element name="a"/><xs:element name="b"/></xs:'+compositor+'></xs:complexType></xs:element></xs:schema>';
  const orderPack={...pack,files:{'message.xsd':Buffer.from(schema).toString('base64')}};
  assert.equal((await validate('<request><a/><b/></request>',orderPack)).valid,true);
  assert.equal((await validate('<request><b/><a/></request>',orderPack)).valid,compositor==='all');
 }
 for(const encoding of ['UTF-8','UTF-16LE','UTF-16BE']){
  const original='<?xml version="1.0" encoding="'+encoding+'"?><request><code>ABC</code></request>';
  const bom=Buffer.from(encoding==='UTF-8'?[239,187,191]:encoding==='UTF-16LE'?[255,254]:[254,255]);
  const content=Buffer.from(original,encoding==='UTF-8'?'utf8':'utf16le');
  if(encoding==='UTF-16BE')content.swap16();
  for(const count of [0,1,2]){
   const bytes=Buffer.concat([...Array(count).fill(bom),content]),result=await validate(bytes);
   assert.equal(result.valid,count<2,encoding+' with '+count+' byte-order marks must preserve the XML document');
  }
 for(const [kind,{pack,cases}] of Object.entries(typed.attributes))for(const [xml,valid] of cases){
   const result=await validate(xml,pack);
   assert.equal(result.runtime,undefined,JSON.stringify(result));
   assert.equal(result.valid,valid,xml+' '+JSON.stringify(result));
  if(!valid&&kind.endsWith('-without-fixed'))assert.ok(result.errors.some(error=>
   error.message.includes("attribute 'peer'")&&error.message.includes('точное календарное ограничение')),JSON.stringify(result));
  else if(!valid&&kind==='calendar-facet')assert.ok(result.errors.some(error=>
   error.message.includes('does not match the fixed value')),JSON.stringify(result));
  else if(!valid&&(kind==='cross-branch-lists'||kind==='duration'&&xml.includes('6782S')))assert.ok(result.errors.some(error=>
   error.message.includes('does not match the fixed value')),JSON.stringify(result));
  else if(!valid&&kind.includes('patterned-')&&!xml.includes('note="bad"')){
   const reason=xml.includes(' 007')?'pattern':'does not match the fixed value';
   assert.ok(result.errors.some(error=>error.message.includes(reason)),JSON.stringify(result));
  }
  else if(!valid&&xml.includes('6782Z"'))assert.ok(result.errors.some(error=>
   /Element '[^']+', attribute '(?:\{urn:wildcard\})?instant': .*does not match the fixed value/.test(error.message)),JSON.stringify(result));
  else if(!valid&&/^(element|simple-content)-/.test(kind)&&xml.includes('6782Z<'))assert.ok(result.errors.some(error=>
   /Element 'request': .*does not match the fixed value/.test(error.message)),JSON.stringify(result));
  }
  for(const {pack,cases} of typed.notation)for(const [xml,valid] of cases){
   const result=await validate(xml,pack);
   assert.equal(result.runtime,undefined,JSON.stringify(result));
   assert.equal(result.valid,valid,xml+' '+JSON.stringify(result));
  }
 }
 const syntax=await validate('<request><code>ABC</request>');
 assert.equal(syntax.errors.length,1,'source excerpt and caret belong to the parser diagnostic');
 assert.match(syntax.errors[0].message,/\^/);
 assert.equal(core.errors(Array.from({length:40},(_,i)=>'input.xml:'+i+': parser error : bad\n<r>\n^').join('\n')).length,30);
 let r=await validate('<request><code>ABC</code></request>');assert.equal(r.valid,true,JSON.stringify(r));
 const reserved=await validate('<request\n xmlns:xml="urn:wrong"><code>ABC</code></request>');
 assert.equal(reserved.valid,false,'zero-exit libxml2 namespace errors must reject XML');
 assert.ok(reserved.errors.some(e=>e.line===2&&/xml namespace prefix mapped to wrong URI/.test(e.message)),JSON.stringify(reserved));
 assert.equal((await validate('<request xmlns:xml="http://www.w3.org/XML/1998/namespace"><code>ABC</code></request>')).valid,true);
 const namespacePack=JSON.parse(require('node:zlib').gunzipSync(fs.readFileSync(path.join(root,'site/schemas/0586b2cc1dc80842ecbd807edebf4875f43cc4ca4ec298670e1c09cf2a3f0879.validation.json.gz'))));
 const namespaceXml='<'+namespacePack.root+' xmlns="'+namespacePack.namespace+'"\n xmlns:xml="http://www.w3.org/XML/1998/namespace"/>';
 assert.equal((await validate(namespaceXml,namespacePack)).valid,true,'historical message 11 accepts its valid XML');
 const namespaceResult=await validate(namespaceXml.replace('http://www.w3.org/XML/1998/namespace','urn:wrong'),namespacePack);
 assert.equal(namespaceResult.valid,false);assert.equal(namespaceResult.errors[0].line,2);
 assert.match(require('../web/validation-messages.js').explain(namespaceResult.errors[0].message),/Префикс xml зарезервирован/);
 for(const declaration of ['<?xml version="1.0" encoding=""?>','<?xml encoding="UTF-8" version="1.0"?>','<?xml version="1.0" encoding="8UTF"?>','<?xml version="1.0" encoding="UTF-8" encoding="UTF-8"?>','<?xml version="1.0" standalone="maybe"?>']){
  const malformed=await validate(declaration+'<request><code>ABC</code></request>');assert.equal(malformed.valid,false,'file declaration must be validated before transcoding: '+declaration);
 }
 r=await validate('<request>\n<code>ABCD</code>\n</request>');assert.equal(r.valid,false);assert.ok(r.errors.some(e=>e.locations?.some(l=>l.path==='/request/code'&&l.field===1)),'real WASM error needs exact field path');assert.ok(r.errors.some(e=>e.line===2&&/length|pattern/i.test(e.message)),JSON.stringify(r));
 for(const eol of ['\r','\r\n','\n']){const raw='<?xml version="1.0" encoding="UTF-8"?>'+eol+'<request>'+eol+'<code>BADCODE</code>'+eol+'</request>';const normalized=raw.replace(/\r\n?/g,'\n'),result=await validate(raw);assert.ok(result.errors.some(e=>e.line===3&&e.locations?.some(l=>l.ranges?.some(x=>normalized.slice(x.start,x.end)==='code'))),'real WASM line/ranges must agree for CR/CRLF/LF');}
 // A single source instance can violate several XSD facets; retain every reason.
 const twoFacets=await validate('<request>\n<code>AB12</code>\n</request>');assert.equal(twoFacets.errors.length,2);const beforeGrouping=JSON.stringify(twoFacets.errors),sameTag=core.groupErrors(twoFacets.errors);assert.equal(sameTag.length,1,'one source tag needs one diagnostic card');assert.equal(sameTag[0].diagnostics.length,2);assert.match(sameTag[0].diagnostics.map(e=>e.message).join(' '),/length/);assert.match(sameTag[0].diagnostics.map(e=>e.message).join(' '),/pattern/);assert.equal(JSON.stringify(twoFacets.errors),beforeGrouping,'grouping must not change raw diagnostics');
 const explain=require('../web/validation-messages.js').explain;
 const facetCases=[
  ['xs:string','<xs:length value="12"/><xs:pattern value="\\d{12}"/>','0000000000000000',['Точная длина по XSD — 12; фактическая — 16.','Ожидается 12 цифр, указано 16.']],
  ['xs:string','<xs:minLength value="2"/>','x',['Минимальная длина по XSD — 2; фактическая — 1.']],
  ['xs:string','<xs:maxLength value="3"/>','xxxxx',['Максимальная длина по XSD — 3; фактическая — 5.']],
  ['xs:string','<xs:enumeration value="A"/><xs:enumeration value="B"/>','C',['Допустимые значения: «A», «B».']],
  ['xs:decimal','<xs:minInclusive value="1"/>','0',['Значение должно быть не меньше 1.']],
  ['xs:decimal','<xs:maxInclusive value="10"/>','11',['Значение должно быть не больше 10.']],
  ['xs:decimal','<xs:minExclusive value="0"/>','0',['Значение должно быть больше 0.']],
  ['xs:decimal','<xs:maxExclusive value="10"/>','10',['Значение должно быть меньше 10.']],
  ['xs:decimal','<xs:fractionDigits value="2"/>','1.234',['Допустимо не больше 2 знаков после десятичной точки.']],
  ['xs:decimal','<xs:totalDigits value="4"/>','12345',['Допустимо не больше 4 значащих цифр.']]
 ];
 for(const [base,facets,value,expected] of facetCases){const schema='<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:codes"><xs:simpleType name="Code"><xs:restriction base="'+base+'">'+facets+'</xs:restriction></xs:simpleType></xs:schema>',sample={...pack,files:{...pack.files,'schemas/codes.xsd':Buffer.from(schema).toString('base64')}},result=await validate('<request><code>'+value+'</code></request>',sample);assert.equal(result.valid,false);assert.deepEqual(result.errors.map(e=>explain(e.message)),expected,'real WASM wording: '+JSON.stringify(result.errors));}
 for(const [base,value] of [['xs:hexBinary','AABB'],['xs:base64Binary','YWI=']]){const schema='<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:codes"><xs:simpleType name="Code"><xs:restriction base="'+base+'"><xs:length value="3"/></xs:restriction></xs:simpleType></xs:schema>',result=await validate('<request><code>'+value+'</code></request>',{...pack,files:{...pack.files,'schemas/codes.xsd':Buffer.from(schema).toString('base64')}});assert.deepEqual(result.errors.map(e=>explain(e.message)),['Точная длина по XSD — 3; фактическая — 2.'],'length facet can count decoded bytes, not visible characters');}
 for(const [type,value,expected] of [['boolean','yes','Ожидается логическое значение: true, false, 1 или 0.'],['decimal','1,23','Ожидается десятичное число; разделитель дробной части — точка.'],['date','2000-02-31','Ожидается корректная дата XSD, например 2000-01-31.']]){const result=await validate('<request><code>'+value+'</code></request>',{...pack,files:{...pack.files,'message.xsd':Buffer.from(main.replace('type="c:Code"','type="xs:'+type+'"')).toString('base64')}});assert.ok(result.errors.some(e=>explain(e.message)===expected),JSON.stringify(result));}
 const repeatedPack={...pack,files:{...pack.files,'message.xsd':Buffer.from(main.replace('name="code" type="c:Code"','name="code" type="c:Code" maxOccurs="unbounded"')).toString('base64')}};
 for(const count of [30,31]){
  const xml='<request>'+('<code>A</code>\n').repeat(count)+'</request>',result=await validate(xml,repeatedPack);
  assert.equal(result.errors.length,30);assert.equal(result.diagnosticsTruncated,count>30);
 }
 const longName='item'+'z'.repeat(3500);
 const manyBytes={...pack,files:{'message.xsd':Buffer.from('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="request"><xs:complexType><xs:sequence><xs:element name="'+longName+'" type="xs:int" maxOccurs="unbounded"/></xs:sequence></xs:complexType></xs:element></xs:schema>').toString('base64')}};
 const clipped=await validate('<request>'+('<'+longName+'>bad</'+longName+'>\n').repeat(25)+'</request>',manyBytes);
 assert.ok(clipped.errors.length<25,'stderr limit must be exercised before reaching the count limit');
 assert.equal(clipped.diagnosticsTruncated,true);
 const repeated=await validate('<request>\n<code>AB12</code>\n<code>CD34</code>\n</request>',repeatedPack);assert.equal(core.groupErrors(repeated.errors).length,2,'same structural path on different lines is two instances');assert.ok(core.groupErrors(repeated.errors).every(g=>g.diagnostics.length===2));
 const ambiguousRepeat=await validate('<request><code>AB12</code><code>CD34</code></request>',repeatedPack);assert.equal(core.groupErrors(ambiguousRepeat.errors).length,ambiguousRepeat.errors.length,'ambiguous instances must not be silently merged');
 const unknown=[{line:1,message:'first syntax error'},{line:1,message:'second syntax error'}];assert.equal(core.groupErrors(unknown).length,2,'line alone cannot identify an XML tag');
 const attrPack={...pack,fields:['request','request/@id'],field_namespaces:[[''],['','urn:codes']],files:{'message.xsd':Buffer.from('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:c="urn:codes"><xs:import namespace="urn:codes" schemaLocation="schemas/codes.xsd"/><xs:element name="request"><xs:complexType><xs:attribute name="id" type="c:Code" use="required"/><xs:attribute ref="c:id" use="required"/></xs:complexType></xs:element></xs:schema>').toString('base64'),'schemas/codes.xsd':Buffer.from(dep.replace('targetNamespace="urn:codes"','targetNamespace="urn:codes" xmlns:c="urn:codes"').replace('</xs:schema>','<xs:attribute name="id" type="c:Code"/></xs:schema>')).toString('base64')}};
 const absentAttrs=await validate('<request/>',attrPack);assert.equal(absentAttrs.errors.length,2);assert.equal(core.groupErrors(absentAttrs.errors).length,2,'missing attributes with the same local name but distinct namespaces must not merge using owner-tag ranges');
 const presentAttrs=await validate('<request xmlns:c="urn:codes" id="AB12" c:id="CD34"/>',attrPack);assert.equal(presentAttrs.errors.length,4);const attrGroups=core.groupErrors(presentAttrs.errors);assert.equal(attrGroups.length,2);assert.ok(attrGroups.every(g=>g.diagnostics.length===2),'present attribute facets group by their own exact ranges');
 const first=twoFacets.errors[0],loc=first.locations[0],reordered={...twoFacets.errors[1],line:3,locations:[{...loc,ranges:[...loc.ranges].reverse()}]};assert.equal(core.groupErrors([first,reordered]).length,1,'same exact tag remains one card across diagnostic lines/range order');
 const differentAttribute={...first,locations:[{...loc,path:loc.path+'/@id'}]};assert.equal(core.groupErrors([first,differentAttribute]).length,2,'attribute restrictions keep their own field navigation');
 const originalSource='<?xml version="1.0" encoding="windows-1251"?><request><code>ABCD</code></request>';r=await validate(originalSource.replace('windows-1251','UTF-8'),pack,originalSource);assert.ok(r.errors.some(e=>e.locations?.some(l=>l.ranges?.some(x=>originalSource.slice(x.start,x.end)==='code'))),'pasted declaration transcoding must not shift source highlight offsets');
 r=await validate("<request><code>attribute 'id'</code></request>");assert.ok(r.errors.every(e=>e.locations?.every(l=>l.path==='/request/code')),'real echoed values cannot invent an attribute');
 r=await validate('<request><code xmlns="urn:wrong">ABC</code></request>');assert.ok(r.errors.some(e=>e.locations?.some(l=>l.field===0&&l.parent)),'foreign namespace must link to confirmed parent only');
 r=await validate('<other>ABC</other>');assert.equal(r.valid,false);assert.match(r.errors[0].message,/корнев/,'other global roots in the same XSD must be rejected');
 r=await validate('<request xmlns="urn:wrong"/>');assert.equal(r.valid,false);assert.match(r.errors[0].message,/корнев/);
 for(const xml of ['<request><code>ABC</request>','<!DOCTYPE request SYSTEM "https://example.invalid/private"><request/>','<!DOCTYPE request [<!ENTITY secret SYSTEM "file:///etc/passwd">]><request>&secret;</request>']){r=await validate(xml);assert.equal(r.valid,false);assert.ok(r.errors.length)}
 const utf16=Buffer.concat([Buffer.from([255,254]),Buffer.from('<?xml version="1.0" encoding="UTF-16"?><request><code>АБВ</code></request>','utf16le')]);assert.equal((await validate(utf16)).valid,true);
 const utf16bad=Buffer.concat([Buffer.from([255,254]),Buffer.from('<?xml version="1.0" encoding=""?><request><code>ABC</code></request>','utf16le')]);assert.equal((await validate(utf16bad)).valid,false,'UTF-16 declaration must also be checked before replacement');
 for(const declaration of ['<?xml version="1.0"?>',"<?xml version='1.0' encoding='UTF-8' standalone='yes'?>",'<?xml\nversion = "1.0"\nstandalone = "no"\n?>'])assert.equal((await validate(declaration+'<request><code>ABC</code></request>')).valid,true,'valid declaration syntax must remain accepted');
 for(const encoding of ['UTF-8','UTF-16','windows-1251']){
  const original='<?xml version="1.0" encoding="'+encoding+'"?>\r\n<request>\r\n<code>AB12</code></request>',bytes=encoding==='UTF-16'?Buffer.concat([Buffer.from([255,254]),Buffer.from(original,'utf16le')]):Buffer.from(original),normalized=original.replace(/\r\n?/g,'\n'),result=await validate(bytes);
  assert.equal(result.valid,false);assert.ok(result.errors.some(e=>e.line===3&&e.locations?.some(l=>l.ranges?.some(range=>normalized.slice(range.start,range.end)==='code'))),'file coordinates must retain the original declaration for '+encoding);
 }
 const cp1251=Buffer.concat([Buffer.from('<?xml version="1.0" encoding="windows-1251"?><request><code>'),Buffer.from([0xc0,0xc1,0xc2]),Buffer.from('</code></request>')]);const cpResult=await validate(cp1251);assert.equal(cpResult.valid,true,JSON.stringify(cpResult));
 const longDecl=Buffer.concat([Buffer.from('<?xml version="1.0"'+' '.repeat(520)),cp1251.subarray('<?xml version="1.0"'.length)]);
 assert.ok(core.inspectBytes(longDecl).includes('АБВ'),'decode the full XML declaration for Windows-1251');
 assert.equal((await validate(longDecl)).valid,true);
 const brokenUtf8=Buffer.concat([Buffer.from('<?xml version="1.0"'+' '.repeat(520)+'encoding="UTF-8"?><request>'),Buffer.from([0xff]),Buffer.from('</request>')]);
 assert.throws(()=>core.inspectBytes(brokenUtf8),/байты/);
 const multi={...pack,fields:['request','request/a','request/a/x','request/b','request/b/x'],field_namespaces:[[''],[''],[''],[''],['']],files:{'message.xsd':Buffer.from('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:complexType name="Block"><xs:sequence><xs:element name="x" type="xs:int"/></xs:sequence></xs:complexType><xs:element name="request"><xs:complexType><xs:sequence><xs:element name="a" type="Block"/><xs:element name="b" type="Block"/></xs:sequence></xs:complexType></xs:element></xs:schema>').toString('base64')}};
 r=await validate('<request><a><x\n>BAD</x></a><b><x>2</x></b></request>',multi);assert.ok(r.errors.some(e=>e.ambiguous&&e.locations.some(l=>l.path==='/request/a/x')),'real multiline errors cannot select only a later valid node');
 const badAscii=Buffer.concat([Buffer.from('<?xml version="1.0" encoding="US-ASCII"?><request>'),Buffer.from([0xe9]),Buffer.from('</request>')]);assert.equal((await validate(badAscii,arbitrary)).valid,false,'invalid ASCII bytes must not be silently repaired');
 assert.equal((await validate('<request><!-- ordinary <!DOCTYPE marker --><![CDATA[<!ENTITY marker]]></request>',arbitrary)).valid,true,'declaration-like text in comments/CDATA is ordinary content');
 const latin=Buffer.concat([Buffer.from('<?xml version="1.0" encoding="ISO-8859-1"?><request>'),Buffer.from([128]),Buffer.from('</request>')]);assert.ok(core.inspectBytes(latin).includes(''),'ISO-8859-1 C1 byte must not become a Windows1252 character');
 assert.throws(()=>core.inspectBytes(new Uint8Array(10*1024*1024+1)),/10/);
 const maximum={...pack,files:{'message.xsd':pack.files['message.xsd'],...Object.fromEntries(Array.from({length:255},(_,i)=>['schemas/Part'+i+'.xsd',pack.files['schemas/codes.xsd']]))}};
 assert.doesNotThrow(()=>core.checkPack(maximum,pack),'256 files fit the browser contract');
 assert.throws(()=>core.checkPack({...maximum,files:{...maximum.files,'schemas/extra.xsd':pack.files['message.xsd']}},pack),/Неполный/,'257 files must be exported only as a local ZIP');
 assert.throws(()=>core.checkPack({...pack,files:{...pack.files,'schemas/Part0.XSD':pack.files['schemas/codes.xsd']}},pack),/путь/,'producer normalizes XSD extension before publishing browser paths');
 const bad={...pack,files:{...pack.files,'../escape.xsd':pack.files['message.xsd']}};assert.throws(()=>core.checkPack(bad,pack),/путь/);
 assert.throws(()=>core.checkPack({...pack,revision_id:'b'.repeat(64)},pack),/редакц/);
 const ctx=vm.createContext({window:{},TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,crypto:webcrypto,btoa:s=>Buffer.from(s,'binary').toString('base64'),atob:s=>Buffer.from(s,'base64').toString('binary'),console,URL,Blob,AbortController,DecompressionStream,Response});
 vm.runInContext(read('web/validation.js').replace('__VALIDATOR_ASSETS__','[]'),ctx);
 const doc=await ctx.window.SedoValidator.createDocument({pack,engine:'/*engine*/',wasm:'AA==',worker:'/*worker*/',core:read('web/validation-core.js').replace(/\r?\n/g,'\r\n'),frame:read('web/validation-frame.js').replace(/\r?\n/g,'\r\n')});
 const csp=doc.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];assert.match(csp,/connect-src 'none'/);assert.match(csp,/default-src 'none'/);assert.match(csp,/form-action 'none'/);assert.match(csp,/worker-src blob:/);assert.doesNotMatch(csp,/script-src[^;]*unsafe-inline/);
 const script=doc.match(/<script>([\s\S]*)<\/script>/)[1],hash=Buffer.from(await webcrypto.subtle.digest('SHA-256',new TextEncoder().encode(script.replace(/\r\n?/g,'\n')))).toString('base64');assert.ok(csp.includes("'sha256-"+hash+"'"),'CSP must authorize exactly the isolated controller');

 // Run the actual isolated UI controller against real WASM workers. An outward
 // message or persistent-storage access is a test failure, not a stubbed success.
 class PrivateNode{constructor(tag){Object.assign(this,{tag,_text:'',className:'',disabled:false,value:'',hidden:false,files:[],children:[],attrs:{},style:{}})}get textContent(){return this._text+this.children.map(x=>x.textContent).join('')}set textContent(v){this._text=String(v);this.children=[]}append(...xs){this.children.push(...xs)}replaceChildren(...xs){this._text='';this.children=[...xs]}setAttribute(k,v){this.attrs[k]=v}setSelectionRange(start,end){this.selectionStart=start;this.selectionEnd=end}focus(){}scrollIntoView(){}}
 const nodes=Object.fromEntries(['xml','xml-text','check','clear','status','errors','xml-preview','validation-results','spec-reviews'].map(id=>[id,new PrivateNode(id)]));
 const privateWalk=n=>[n,...n.children.flatMap(privateWalk)];
 let uiDone,uiTimeout;const fieldMessages=[];
 class UIWorker{postMessage(data){validate(data.bytes,data.pack,data.source).then(result=>{if(!this.stopped)this.onmessage({data:result});uiDone?.()})}terminate(){this.stopped=true}}
 const bootNodes=Object.fromEntries(Object.keys(nodes).map(id=>[id,new PrivateNode(id)]));
 const bootDoc=await ctx.window.SedoValidator.createDocument({pack,engine:'/* engine */',wasm:'AA==',core:read('web/validation-core.js'),messages:read('web/validation-messages.js'),source:read('web/validation-source.js'),paths:read('web/validation-paths.js'),worker:read('web/validation-worker.js'),frame:read('web/validation-frame.js')});
 vm.runInNewContext(bootDoc.match(/<script>([\s\S]*)<\/script>/)[1],{self:{},document:{getElementById:id=>bootNodes[id],createElement:tag=>new PrivateNode(tag),createTextNode:text=>{const n=new PrivateNode('#text');n.textContent=text;return n}},parent:{postMessage(){throw Error('Source escaped iframe')}},Blob,URL:{createObjectURL:()=> 'blob:private',revokeObjectURL(){}},Worker:UIWorker,Uint8Array,TextEncoder,TextDecoder,atob,btoa,setTimeout,clearTimeout,addEventListener(){}});
 assert.ok(bootNodes['xml-preview'].children.length,'actual assembled iframe must initialize source module without injected globals');
 bootNodes['xml-text'].value='<request><code>AB12</code></request>';bootNodes['xml-text'].oninput();const bootDone=new Promise(resolve=>{uiDone=resolve});await bootNodes.check.onclick();await bootDone;uiDone=null;assert.match(bootNodes.status.textContent,/не соответствует/);const bootReasons=privateWalk(bootNodes.errors).filter(n=>n.className==='error-explanation');assert.equal(bootReasons.length,2,'actual assembled srcdoc must render every Russian reason');assert.ok(bootReasons.every(n=>/[А-Яа-я]/.test(n.textContent)&&!n.textContent.includes('Schemas validity error')),'actual emitted script must initialize formatter before controller');
 const frameContext=vm.createContext({self:{SedoValidationCore:core,SedoValidationMessages:require('../web/validation-messages.js'),SedoXmlSource:require('../web/validation-source.js')},document:{getElementById:id=>nodes[id],createElement:tag=>new PrivateNode(tag),createTextNode:text=>{const n=new PrivateNode('#text');n.textContent=text;return n}},SEDO_PACK:pack,SEDO_REVIEWS:[],SEDO_PARENT_ORIGIN:'https://example.test',parent:{postMessage:(data,origin)=>fieldMessages.push({data,origin})},SEDO_WORKER:'',SEDO_WASM64:'',Worker:UIWorker,URL:{createObjectURL:()=> 'blob:local',revokeObjectURL(){}},Blob,Uint8Array,TextEncoder,setTimeout:fn=>{uiTimeout=fn;return 1},clearTimeout:()=>{uiTimeout=null},addEventListener(){},postMessage(){throw Error('Private data escaped the frame')},localStorage:new Proxy({},{get(){throw Error('Private data persisted')}})});
 vm.runInContext(read('web/validation-frame.js'),frameContext);
 async function chooseAndRun(text){const bytes=Buffer.from(text);nodes.xml.files=[{size:bytes.length,arrayBuffer:async()=>Uint8Array.from(bytes).buffer}];nodes.xml.onchange();const done=new Promise(resolve=>{uiDone=resolve});await nodes.check.onclick();await done;uiDone=null}
 await chooseAndRun('<request><code>ABC</code></request>');assert.match(nodes.status.textContent,/соответствует XSD/);assert.equal(nodes.check.disabled,false);
 await chooseAndRun('<request>\n<code>AB12</code></request>');assert.match(nodes.status.textContent,/не соответствует/);assert.ok(nodes.errors.children.some(x=>x.textContent.includes('Строка 2')));
 assert.equal(nodes.errors.children.length,1,'real controller must group two facet errors into one card');const facetCard=nodes.errors.children[0];assert.equal(facetCard.children.filter(n=>n.tag==='code').length,1,'one shared XML path');assert.equal(facetCard.children.filter(n=>n.tag==='button'&&n.textContent==='Показать тег в XML').length,1);assert.equal(facetCard.children.filter(n=>n.tag==='button'&&n.textContent==='Посмотреть ограничения').length,1);const reasons=facetCard.children.find(n=>n.className==='error-diagnostics');assert.ok(reasons);assert.equal(reasons.children.length,2);assert.match(reasons.textContent,/length/);assert.match(reasons.textContent,/pattern/);const uiRaw=(await validate('<request>\n<code>AB12</code></request>')).errors;for(const [i,reason] of reasons.children.entries()){const summary=reason.children.find(n=>n.className==='error-explanation');assert.ok(summary,'each reason needs a Russian explanation');assert.ok(/[А-Яа-я]/.test(summary.textContent));assert.ok(!/Schemas validity error/.test(summary.textContent));const detail=reason.children.find(n=>n.tag==='details');assert.ok(detail);assert.equal(detail.open,false,'raw diagnostic is collapsed initially');assert.equal(detail.children[0].tag,'summary');assert.equal(detail.children[0].textContent,'Подробнее');assert.equal(detail.children[1].textContent,uiRaw[i].message,'raw XSD text must be unchanged');}
 const errorCard=nodes.errors.children.find(x=>x.children.some(n=>n.tag==='code'));assert.ok(errorCard,'diagnostic must display its XML tag path');assert.ok(errorCard.children.some(n=>n.textContent==='/request/code'));assert.equal(fieldMessages.length,0,'validation alone must never post to parent');const sourceJump=errorCard.children.find(n=>n.className==='error-message');assert.ok(sourceJump,'error text must be a keyboard-accessible source jump');sourceJump.onclick();assert.ok(privateWalk(nodes['xml-preview']).some(n=>n.tag==='mark'&&n.textContent==='code'));assert.equal(fieldMessages.length,0,'source navigation must remain entirely inside private frame');const jump=errorCard.children.find(n=>n.tag==='button'&&n.textContent==='Посмотреть ограничения');assert.ok(jump);jump.onclick();assert.deepEqual(JSON.parse(JSON.stringify(fieldMessages)),[{data:{type:'sedo-validation-field',revision:pack.revision_id,field:1},origin:'https://example.test'}],'only a public field index may leave isolation on user click');
 // Correction after selecting a file must validate the draft, never reread the file.
 const sourceButton=label=>privateWalk(nodes['xml-preview']).find(n=>n.tag==='button'&&n.textContent===label);
 assert.ok(sourceButton('Редактировать XML'),'file source needs inline editing');sourceButton('Редактировать XML').onclick();
 const sourceEditor=privateWalk(nodes['xml-preview']).find(n=>n.tag==='textarea');assert.ok(sourceEditor&&!sourceEditor.hidden);sourceEditor.value='<request>\n<code>ABC</code></request>';sourceEditor.oninput();assert.equal(nodes.errors.children.length,0);assert.match(nodes.status.textContent,/измен/);assert.equal(fieldMessages.length,1,'editing cannot transmit to parent');
 let editedDone=new Promise(resolve=>{uiDone=resolve});await sourceButton('Проверить исправленный XML').onclick();await editedDone;uiDone=null;assert.match(nodes.status.textContent,/соответствует XSD/,'recheck must use corrected XML rather than original invalid file');assert.equal(sourceEditor.hidden,false);assert.ok(sourceEditor.value.includes('ABC'));
 sourceEditor.value='<request><code>ABCD</code></request>';sourceEditor.oninput();editedDone=new Promise(resolve=>{uiDone=resolve});await nodes.check.onclick();await editedDone;uiDone=null;assert.match(nodes.status.textContent,/не соответствует/,'global check also uses the draft');
 await nodes.check.onclick();const late=new Promise(resolve=>{uiDone=resolve});sourceEditor.value='<request><code>ABC</code></request>';sourceEditor.oninput();await late;uiDone=null;assert.match(nodes.status.textContent,/измен/);assert.equal(nodes.errors.children.length,0,'late errors cannot restore stale source diagnostics');
 sourceEditor.value='';sourceEditor.oninput();assert.equal(nodes.check.disabled,true);assert.equal(sourceButton('Проверить исправленный XML').disabled,true);assert.equal(fieldMessages.length,1);
 await chooseAndRun('<request><code>ABC</code></request>');assert.match(nodes.status.textContent,/соответствует XSD/);assert.equal(sourceEditor.value,'','new file must discard the draft');assert.equal(sourceEditor.hidden,true);
 nodes.clear.onclick();assert.equal(nodes.errors.children.length,0);assert.equal(nodes.xml.value,'');assert.equal(nodes['xml-preview'].hidden,true);assert.ok(!nodes['xml-preview'].textContent.includes('ABCD'));assert.equal(nodes.check.disabled,true);assert.match(nodes.status.textContent,/очищены/);
 nodes['xml-text'].value='<request><code>ABC</code></request>';nodes.xml.files=[];nodes['xml-text'].oninput();const pasteDone=new Promise(resolve=>{uiDone=resolve});await nodes.check.onclick();await pasteDone;uiDone=null;assert.match(nodes.status.textContent,/соответствует XSD/);nodes.clear.onclick();assert.equal(nodes['xml-text'].value,'');
 for(const declaration of ['<?xml version="1.0" encoding=""?>','<?xml encoding="UTF-8" version="1.0"?>','<?xml version="1.0" encoding="bad name"?>']){
  nodes['xml-text'].value=declaration+'<request><code>ABC</code></request>';nodes['xml-text'].oninput();await nodes.check.onclick();assert.match(nodes.status.textContent,/объявлен.*XML/i,'pasted declaration must fail before worker starts');assert.equal(nodes.status.className,'invalid');
 }
 for(const encoding of ['UTF-8','UTF-16','windows-1251']){
  const original='<?xml version="1.0" encoding="'+encoding+'"?><request><code>AB12</code></request>';nodes['xml-text'].value=original;nodes['xml-text'].oninput();const done=new Promise(resolve=>{uiDone=resolve});await nodes.check.onclick();await done;uiDone=null;assert.match(nodes.status.textContent,/не соответствует/);const ranges=privateWalk(nodes['xml-preview']);assert.ok(ranges.some(n=>n.tag==='mark'&&n.textContent==='code'),'transcoding must retain original source ranges for '+encoding);assert.ok(ranges.some(n=>n.textContent.includes('encoding="'+encoding+'"')),'source declaration must stay unchanged');
 }
 let releaseRead;nodes.xml.files=[{size:10,arrayBuffer:()=>new Promise(resolve=>{releaseRead=resolve})}];nodes.xml.onchange();const pending=nodes.check.onclick();nodes.clear.onclick();releaseRead(new Uint8Array([60,120,47,62]).buffer);await pending;assert.match(nodes.status.textContent,/очищены/,'cleared pending input must never reappear');
 nodes.xml.files=[];nodes['xml-text'].value='<request><code>ABC</code></request>';nodes['xml-text'].oninput();await nodes.check.onclick();assert.equal(typeof uiTimeout,'function');uiTimeout();assert.match(nodes.status.textContent,/30 секунд/);assert.equal(nodes.check.disabled,false);await new Promise(resolve=>{uiDone=resolve});uiDone=null;assert.match(nodes.status.textContent,/30 секунд/,'late worker results must not overwrite timeout');
 UIWorker.prototype.postMessage=function(){queueMicrotask(()=>this.onerror())};await nodes.check.onclick();await Promise.resolve();assert.match(nodes.status.textContent,/Ошибка запуска/);assert.equal(nodes.check.disabled,false);
 // Exact identity must be checked before the file chooser exists.
 await assert.rejects(()=>ctx.window.SedoValidator.createDocument({pack,expected:{...pack,environment:'test'},engine:'',wasm:'',worker:'',core:'',frame:''}),/редакц/);


 // Exercise actual async loader with public assets. Delayed responses ignore abort
 // deliberately, so only the real generation check can prevent stale insertion.
 const crypto=require('node:crypto'),zlib=require('node:zlib'),events={};
 const assetFiles=[['engine','vendor/xmllint/xmllint-browser.mjs'],['wasm','vendor/xmllint/xmllint.wasm'],['core','validation-core.js'],['messages','validation-messages.js'],['source','validation-source.js'],['paths','validation-paths.js'],['worker','validation-worker.js'],['frame','validation-frame.js']];
 const resources=new Map(assetFiles.map(([,name])=>[name,fs.readFileSync(path.join(root,'web',name))]));
 const hashOf=x=>crypto.createHash('sha256').update(x).digest('hex');const assets=assetFiles.map(([key,name])=>({key,path:name,sha:hashOf(resources.get(name))}));
 const compressed=zlib.gzipSync(JSON.stringify(pack));const row={...pack,validation_download:'schemas/'+pack.revision_id+'.validation.json.gz',validation_sha256:hashOf(compressed)};resources.set(row.validation_download,compressed);
 class PanelNode{constructor(tag){this.tag=tag;this.children=[];this.textContent='';this.attrs={};this.contentWindow={}}setAttribute(k,v){this.attrs[k]=v}append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n)}}remove(){this.parent.children=this.parent.children.filter(x=>x!==this)}}
 let release,gate=new Promise(resolve=>{release=resolve}),delay=true;
 const parentContext=vm.createContext({window:{isSecureContext:true,addEventListener:(name,fn)=>{events[name]=fn}},document:{createElement:tag=>new PanelNode(tag)},TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,crypto:webcrypto,btoa:s=>Buffer.from(s,'binary').toString('base64'),atob:s=>Buffer.from(s,'base64').toString('binary'),console,URL,Blob,AbortController,DecompressionStream,Response,fetch:async url=>{if(delay)await gate;return new Response(resources.get(url.split('?')[0]))}});
 vm.runInContext(read('web/validation.js').replace('__VALIDATOR_ASSETS__',JSON.stringify(assets)),parentContext);const ui=parentContext.window.SedoValidator,host=new PanelNode('host');
 const stale=ui.mount(row,host);ui.dispose();delay=false;release();await stale;assert.equal(host.children.length,0,'closing during preparation must not recreate the private window');
 const selected=[];await ui.mount(row,host,path=>selected.push(path));assert.equal(host.children.length,1);const iframe=host.children[0].children.find(n=>n.tag==='iframe');assert.ok(iframe,'verified selected pack must create chooser frame');assert.equal(iframe.attrs.sandbox,'allow-scripts','parent must never get same-origin access to private file input');
 const data={type:'sedo-validation-field',revision:row.revision_id,field:1},send=(source,body,origin='null')=>events.message({source,data:body,origin});
 send({},data);send(iframe.contentWindow,{...data,revision:'stale'});send(iframe.contentWindow,{...data,field:-1});send(iframe.contentWindow,{...data,field:2});send(iframe.contentWindow,{...data,field:'1'});send(iframe.contentWindow,{...data,xml:'PRIVATE'});send(iframe.contentWindow,data,'https://foreign.test');assert.deepEqual(selected,[],'spoofed/stale/private/out-of-range messages must be ignored');
 send(iframe.contentWindow,data);assert.deepEqual(selected,['request/code']);assert.equal(host.children[0].children.find(n=>n.tag==='iframe'),iframe,'field navigation cannot recreate private iframe');
 assert.equal(typeof events.pagehide,'function','leaving the page must discard private state before BFCache');events.pagehide();assert.equal(host.children.length,0,'history cache must not retain a broken or private validation window');
 await ui.mount({...row,validation_sha256:'0'.repeat(64)},host);assert.ok(host.children[0].children.some(n=>n.textContent.includes('Контрольная сумма')));assert.ok(!host.children[0].children.some(n=>n.tag==='iframe'),'hash mismatch must leave no private input');ui.dispose();
 if(process.argv.includes('--all-editions')){
  const zlib=require('node:zlib'),crypto=require('node:crypto');const catalog=JSON.parse(read('site/catalog-data.js').replace(/^window.SEDO_CATALOG=/,'').replace(/;$/,''));let count=0;const seen=new Set();
  for(const row of catalog.revisions.filter(r=>r.validation_download)){
   const bytes=fs.readFileSync(path.join(root,'site',row.validation_download));assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),row.validation_sha256);
   const p=JSON.parse(zlib.gunzipSync(bytes));core.checkPack(p,row);const key=crypto.createHash('sha256').update(JSON.stringify([p.root,p.namespace,p.files])).digest('hex');if(seen.has(key))continue;seen.add(key);
   const result=await validate(p.namespace?'<m:'+p.root+' xmlns:m="'+p.namespace+'"/>':'<'+p.root+'/>',p);assert.equal(result.runtime,undefined,'WASM schema compilation failed: '+row.number+' '+row.environment+' '+JSON.stringify(result));count++;
  }
  console.log('All published schema closures compiled in WASM:',count);
 }
 console.log('Browser validation: real WASM imports/facets/root/encoding/DTD and isolated document policy passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
