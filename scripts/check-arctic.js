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

assert(html.includes('living-water.js')&&html.includes('living-water.css'));const motion=fs.readFileSync('living-water.js','utf8');assert(motion.includes('water-current')&&motion.includes('local-reflect')&&motion.includes('window-hidden')&&!/getContext\(|cellular\(/.test(motion));console.log('Living-water assets and fallback contracts OK');

assert(html.includes('frost-scenes.js')&&html.includes('frost-scenes.css'));assert(js.includes("BloopScenes.show('call')")&&js.includes("BloopScenes.show('mini')"));assert(fs.existsSync('frost-crystals.svg'));assert(fs.readFileSync('frost-scenes.css','utf8').includes('#main-scene.scene-excluded{display:none!important}'));console.log('Exclusive scene and frost transition contracts OK');

assert(!html.includes('north.css')&&!html.includes('abyss.css')&&!html.includes('depth.css'));assert(fs.readFileSync('glacial-water.svg','utf8').includes('id="streaks"'));console.log('Frost Classic composition and non-cellular water retained');

assert(html.includes('polish.js')&&html.includes('polish.css'));for(const id of ['polish-search','polish-query','polish-jump','polish-copy-message','polish-deafen'])assert(ids.includes(id));

for(const id of ['flow-pin-contact','flow-deafen','flow-mini-deafen'])assert(ids.includes(id));

assert(html.includes('motion.css')&&html.includes('motion.js'));for(const id of ['motion-expressive','motion-calm','motion-mode-note'])assert(ids.includes(id));
