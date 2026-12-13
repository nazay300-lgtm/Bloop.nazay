const fs=require('fs'),assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8'),js=fs.readFileSync('renderer.js','utf8'),ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
assert.equal(new Set(ids).size,ids.length,'duplicate ids');
for(const id of ['stage-1','stage-2','stage-3','arctic-find','arctic-chat','contact-list','call-screen','btn-mute','btn-share-screen','btn-end-call','btn-check-updates','btn-install-update','radmin-refresh','radmin-directory-status','nearby-search','nearby-users-list','dev-enabled','dev-start','dev-count','dev-call-bar','background-keep','missed-calls-list'])assert(ids.includes(id),'missing '+id);
assert(!html.includes('cloud/client.js')&&!html.includes('internet.js')&&!html.includes('cloud-account-modal')&&!html.includes('find-ip'));
assert(!/\b(?:Cloud|Internet)\./.test(js));assert(js.includes('iceServers:[]')&&js.includes('rememberRadminUser')&&js.includes('group_created_v2')&&js.includes('text_ack'));
for(const p of ['logo.png','ice-wall.svg','water.svg','caustic.svg'])assert(fs.existsSync(p));
console.log('Radmin UI and retained feature contracts OK');

for(const id of ['btn-camera','btn-dock-chat','chat-header-avatar','chat-header-presence'])assert(ids.includes(id),'missing '+id);for(const path of ['glacial.css','glacial-water.svg','glacial-ice.svg','glass-flow.svg','call-layout.js'])assert(fs.existsSync(path));assert(!fs.readFileSync('intro.js','utf8').includes('pointermove'));console.log('Glacial visual contracts OK');

const glacial=fs.readFileSync('glacial.css','utf8');assert(glacial.includes('calc(var(--side)*1.39)'));assert(fs.readFileSync('glacial-ice.svg','utf8').includes('clipPath'));console.log('Reference iceberg and water assets present');

assert(html.includes('frost-scenes.js')&&html.includes('frost-scenes.css'));assert(js.includes("BloopScenes.show('call')")&&js.includes("BloopScenes.show('mini')"));assert(fs.existsSync('frost-crystals.svg'));assert(fs.readFileSync('frost-scenes.css','utf8').includes('#main-scene.scene-excluded{display:none!important}'));console.log('Exclusive scene and frost transition contracts OK');

assert(html.includes('depth.js')&&html.includes('depth.css'));for(const id of ['depth-pin','depth-search','depth-query','depth-motion','depth-mood','depth-deafen','depth-share-quality','depth-latest'])assert(ids.includes(id),'missing '+id);console.log('Depth controls present');

assert(html.includes('north.css')&&html.includes('north-motion.js')&&!html.includes('living-water.js')&&!html.includes('abyss.css'));for(const path of ['north-ice.svg','north-field.svg'])assert(fs.readFileSync(path,'utf8').includes('<svg'));assert(!/WebGL|getContext\(/.test(fs.readFileSync('north-motion.js','utf8')));console.log('North original art and lightweight motion contracts OK');

const ice=fs.readFileSync('north-ice.svg','utf8'),water=fs.readFileSync('north-field.svg','utf8');assert(ice.includes('id="marble"')&&ice.includes('id="frost"')&&(ice.match(/<path /g)||[]).length>250);assert(water.includes('id="ripples"')&&water.includes('id="water"')&&water.includes('id="bank2"'));console.log('Glacier detailed vector materials present');
