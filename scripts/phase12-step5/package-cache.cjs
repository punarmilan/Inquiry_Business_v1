// Rebuilds the single authoritative package for the two independent Docker contexts.
// No flags bypass dependency resolution or run dependency lifecycle scripts.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..');process.chdir(root);
const npm=path.join(path.dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
if(!fs.existsSync(npm))throw Error('Bundled npm CLI not found; use npm pack/install as documented');
execFileSync(process.execPath,[npm,'pack','./packages/cache-core','--pack-destination','./mobile/backend/vendor','--ignore-scripts'],{stdio:'inherit',windowsHide:true});
const name='inquiryexperts-cache-core-1.0.0.tgz';
fs.copyFileSync('mobile/backend/vendor/'+name,'website/backend/vendor/'+name);
for(const kind of ['mobile','website'])execFileSync(process.execPath,[npm,'install','./vendor/'+name,'--save-exact','--ignore-scripts','--no-audit','--no-fund'],{cwd:path.join(root,kind,'backend'),stdio:'inherit',windowsHide:true});
const source=fs.readFileSync('packages/cache-core/index.cjs');
for(const kind of ['mobile','website'])if(!source.equals(fs.readFileSync(kind+'/backend/node_modules/@inquiryexperts/cache-core/index.cjs')))throw Error('Installed shared cache source mismatch');
console.log('Both independent backends contain the same canonical cache implementation');
