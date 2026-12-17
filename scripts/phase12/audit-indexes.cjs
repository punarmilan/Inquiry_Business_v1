// Explicit schema-to-manifest audit; no database connection.
const fs=require('fs'),path=require('path');
const repoRoot=path.resolve(__dirname,'../..');
const snapshot=require('./schema-indexes.json'),candidates=require('./index-manifest.cjs');
const normalize=o=>Object.fromEntries(['unique','sparse','partialFilterExpression','expireAfterSeconds','collation'].filter(k=>o?.[k]!==undefined).map(k=>[k,o[k]]));
const identity=s=>s.collection+':'+JSON.stringify(s.key);
function audit(){
 const definitions=[],differences=[],conflicts=[];
 for(const root of ['mobile/backend','website/backend'])for(const file of fs.readdirSync(path.join(repoRoot,root,'src/models')).filter(f=>f.endsWith('.js'))){const m=require(path.resolve(repoRoot,root,'src/models',file));for(const [key,options]of m.schema.indexes())definitions.push({root,model:m.modelName,collection:m.collection.name,key,options});}
 for(const d of definitions){const saved=snapshot.find(s=>identity(s)===identity(d));if(!saved||JSON.stringify(normalize(saved.options))!==JSON.stringify(normalize(d.options)))conflicts.push({model:d.model,root:d.root,key:d.key,reason:'authoritative snapshot drift'});}
 const groups=new Map();for(const d of definitions){const k=identity(d);const list=groups.get(k)||[];list.push(d);groups.set(k,list);}
 const duplicateDeclarations=[...groups.entries()].filter(([,a])=>a.length>1).map(([identity,rows])=>({identity,roots:rows.map(r=>r.root)}));
 const perRoot=root=>definitions.filter(d=>d.root===root);
 for(const d of perRoot('mobile/backend'))if(!perRoot('website/backend').some(s=>identity(s)===identity(d)))differences.push({collection:d.collection,key:d.key,only:'mobile'});
 const additions=candidates.filter(c=>snapshot.some(s=>identity(s)===identity(c)));
 if(additions.length)conflicts.push(...additions.map(c=>({reason:'candidate duplicates snapshot',collection:c.collection,key:c.key})));
 const unique=[...new Map([...snapshot,...candidates].map(s=>[identity(s),s])).values()];
 const prefixOverlaps=[];for(const a of unique)for(const b of unique){const ka=Object.entries(a.key),kb=Object.entries(b.key);if(a.collection===b.collection&&ka.length<kb.length&&ka.every(([k,v],i)=>kb[i][0]===k&&kb[i][1]===v))prefixOverlaps.push({collection:a.collection,short:a.key,long:b.key,review:'retain; uniqueness/sparsity/partial filters and workload may differ'});}
 return {conflicts,duplicateDeclarations,differences,prefixOverlaps,candidateCount:candidates.length};
}
if(require.main===module){const result=audit();fs.writeFileSync('tmp/phase12b-index-audit.json',JSON.stringify(result,null,2));console.log(JSON.stringify({conflicts:result.conflicts.length,duplicateDeclarations:result.duplicateDeclarations.length,missingWebsiteDeclarations:result.differences.length,candidates:result.candidateCount}));if(result.conflicts.length)process.exitCode=1;}
module.exports={audit};
