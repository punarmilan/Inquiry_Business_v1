// Generates only isolated local cache configuration; never reads application .env files.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'tmp/phase12-step5'),privateDir=path.join(out,'private');
fs.mkdirSync(privateDir,{recursive:true});fs.writeFileSync(path.join(out,'.gitignore'),'private/\nnpm-cache/\n');
const passwordFile=path.join(privateDir,'redis-password');
if(!fs.existsSync(passwordFile))fs.writeFileSync(passwordFile,crypto.randomBytes(32).toString('hex'));
const password=fs.readFileSync(passwordFile,'utf8');if(!/^[a-f0-9]{64}$/.test(password))throw Error('Existing fixture password format invalid; do not overwrite automatically');
const configFile=path.join(privateDir,'redis.conf');
if(!fs.existsSync(configFile))fs.writeFileSync(configFile,'bind 0.0.0.0\nprotected-mode yes\nport 6379\nmaxmemory 128mb\nmaxmemory-policy allkeys-lfu\nsave ""\nappendonly no\nloglevel warning\nrequirepass '+password+'\n');
const compose=path.join(out,'redis.compose.yml');
if(!fs.existsSync(compose))fs.writeFileSync(compose,`services:
  redis:
    image: redis:8.4.10-alpine@sha256:0c0e8ac24792a847348f32f0f319315f450ce05b497cc5ca73aaaa60021e3b45
    command: ["redis-server", "/run/cache/redis.conf"]
    ports: ["127.0.0.1:6395:6379"]
    volumes:
      - ./private/redis.conf:/run/cache/redis.conf:ro
      - ./private/redis-password:/run/cache/password:ro
    healthcheck:
      test: ["CMD-SHELL", "REDISCLI_AUTH=\\\"$$(cat /run/cache/password)\\\" redis-cli ping | grep -qx PONG"]
      interval: 10s
      timeout: 3s
      retries: 3
    mem_limit: 192m
    cpus: 1.0
    labels:
      inquiryexperts.fixture: phase12-step5
`);
console.log('Isolated Redis fixture configuration ready; existing credentials/configuration preserved');
