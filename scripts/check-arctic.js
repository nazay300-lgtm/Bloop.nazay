const fs=require('fs'),assert=require('assert/strict');
const html=fs.readFileSync('index.html','utf8'),js=fs.readFileSync('renderer.js','utf8'),css=fs.readFileSync('styles.css','utf8');
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
assert.equal(new Set(ids).size,ids.length,'duplicate ids');
for(const id of ['stage-1','stage-2','stage-3','arctic-find','arctic-empty-find','arctic-chat','contact-list','btn-create-group-inline','call-screen','btn-mute','btn-share-screen','btn-end-call','btn-check-updates','btn-install-update']) assert(ids.includes(id),'missing '+id);
assert(!html.includes('design-refresh.css')&&!html.includes('intro.css'));
assert(fs.existsSync('logo.png')&&fs.existsSync('ice-wall.svg'));
assert(css.includes('prefers-reduced-motion'));
assert(js.includes("getAppVersion"));
console.log('Arctic UI static contract OK');

const intro=fs.readFileSync('intro.js','utf8');assert(!intro.includes('arctic-intro'),'launch overlay must be removed');assert(!html.includes('cdnjs.cloudflare.com'),'external cropper must be removed');for(const id of ['arctic-new-group','arctic-empty-group','arctic-call-quality','arctic-crop-preview'])assert(ids.includes(id),'missing '+id);assert(js.includes('group_created_v2')&&js.includes('getStats()'));console.log('Arctic 1.2 contracts OK');

assert(html.includes('internet.js'));for(const id of ['internet-friend-code','internet-add','internet-enabled','contact-filter','find-my-code'])assert(ids.includes(id),'missing '+id);assert(js.includes('receiveSignal')&&js.includes('preferredRoute'));console.log('Internet UI contract OK');

assert(html.includes('arctic-effects'));assert(js.includes('flushPeerOutbox')&&js.includes('text_ack'));assert(fs.existsSync('caustic.svg'));console.log('Arctic 1.3 UI and outbox contract OK');

assert(html.includes('dev.js'));for(const id of ['dev-enabled','dev-start','dev-count','dev-call-bar','profile-public-address','background-keep','missed-calls-list'])assert(ids.includes(id),'missing '+id);assert(js.includes('callback_request')&&js.includes('callback_ack'));assert(fs.existsSync('water.svg'));const dev=fs.readFileSync('dev.js','utf8');assert(!/sendOverChannel|connectRoute|RTCPeerConnection/.test(dev),'preview must be local');console.log('Arctic 1.4 contracts OK');

assert(html.includes('cloud/client.js'));for(const id of ['cloud-query','cloud-search','cloud-account-modal','cloud-register','cloud-requests'])assert(ids.includes(id),'missing '+id);assert(fs.existsSync('cloud/config.js'));console.log('Arctic 1.5 directory UI contract OK');
