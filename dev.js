/* Local-only call preview; never creates a network peer. */
let devCall=null;
function setupDevUI(){
 const toggle=$('dev-enabled'),options=$('dev-options');
 toggle.checked=localStorage.getItem('bloop_dev')==='on';options.classList.toggle('hidden',!toggle.checked);
 toggle.onchange=()=>{localStorage.setItem('bloop_dev',toggle.checked?'on':'off');options.classList.toggle('hidden',!toggle.checked)};
 $('dev-start').onclick=startDevCall;$('dev-speaking').onclick=()=>{if(!devCall)return;devCall.speaker=(devCall.speaker+1)%devCall.names.length;renderDevSpeaker()};
 $('dev-mic-test').onclick=toggleDevMic;$('dev-share-demo').onclick=toggleDevShare;
}
function startDevCall(){
 if(isInCall||incomingOfferData||startCall.connecting)return showToast('Заверши текущий звонок или вызов');
 const n=Math.min(6,Math.max(2,Number($('dev-count').value)||3));
 devCall={names:['Север','Лёд','Волна','Полюс','Фьорд'].slice(0,n-1),speaker:0,mutes:new Set(),savedVolume:callSettings.masterVolume,ctx:null,micTimer:null,micStream:null};
 isInCall=true;isMuted=false;callTitle='Тестовый звонок';callChatMessages=[];setMuteUI(false);closeModal('settings-modal');openCallScreen();
 $('call-screen').classList.add('dev-preview');$('dev-call-bar').classList.remove('hidden');$('arctic-call-quality').textContent='Локальный тест';
 const grid=$('call-video-grid');
 devCall.names.forEach((name,i)=>{const tile=document.createElement('div');tile.className='video-container dev-participant';tile.dataset.devIndex=String(i);
 const avatar=document.createElement('div');avatar.className='call-avatar-large dev-avatar';avatar.dataset.tone=String(i%3);avatar.textContent=name[0];
 const label=document.createElement('div');label.className='participant-name';label.textContent=name;
 tile.append(avatar,label);grid.append(tile)});
 renderDevSpeaker();renderDevMuteList();$('dev-mic-level').textContent='Микрофон не запущен';
}
function renderDevSpeaker(){if(!devCall)return;document.querySelectorAll('.dev-participant').forEach(el=>el.classList.toggle('speaking',Number(el.dataset.devIndex)===devCall.speaker&&!devCall.mutes.has(Number(el.dataset.devIndex))))}
function renderDevMuteList(){const list=$('participant-mute-list');list.textContent='';if(!devCall)return;devCall.names.forEach((name,i)=>{const row=document.createElement('label');row.className='participant-mute-row';const cb=document.createElement('input');cb.type='checkbox';cb.checked=devCall.mutes.has(i);cb.onchange=()=>{if(!devCall)return;if(cb.checked)devCall.mutes.add(i);else devCall.mutes.delete(i);renderDevSpeaker()};row.append(document.createTextNode(name),cb);Depth.addVolume(row,'dev-'+i,()=>{});list.append(row)})}
function stopDevMic(state){clearInterval(state.micTimer);state.micTimer=null;state.micStream?.getTracks().forEach(t=>t.stop());state.micStream=null;state.ctx?.close().catch(()=>{});state.ctx=null;if(devCall===state){localStream=null;$('dev-mic-level').textContent='Микрофон не запущен';$('dev-mic-test').textContent='Микрофон'}}
async function toggleDevMic(){
 const state=devCall;if(!state)return;if(state.micStream){stopDevMic(state);return}if(state.micPending)return;state.micPending=true;
 try{const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
 if(devCall!==state){stream.getTracks().forEach(t=>t.stop());return}
 state.micStream=stream;localStream=stream;stream.getAudioTracks().forEach(t=>t.enabled=!isMuted);
 const ctx=new AudioContext();state.ctx=ctx;const analyser=ctx.createAnalyser();analyser.fftSize=512;ctx.createMediaStreamSource(stream).connect(analyser);await ctx.resume();
 if(devCall!==state)return;
 const samples=new Float32Array(analyser.fftSize);$('dev-mic-test').textContent='Стоп микрофон';
 state.micTimer=setInterval(()=>{if(devCall!==state)return;analyser.getFloatTimeDomainData(samples);let sum=0;for(const s of samples)sum+=s*s;const rms=Math.sqrt(sum/samples.length);const value=isMuted?0:Math.min(100,Math.round(rms*300));$('dev-mic-level').textContent=isMuted?'Выключен':'Уровень: '+value+'%';$('self-tile')?.classList.toggle('speaking',value>9)},100);
 }catch(e){if(devCall===state){stopDevMic(state);showToast('Микрофон недоступен')}}finally{state.micPending=false}
}
function toggleDevShare(){
 if(!devCall)return;const existing=$('dev-share-tile');if(existing){existing.remove();return}
 const tile=document.createElement('div');tile.id='dev-share-tile';tile.className='video-container screen-share dev-share-tile';
 const preview=document.createElement('div');preview.className='dev-share-image';preview.innerHTML='<div class="share-emblem"><svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M12 17v4m-5 0h10"/></svg></div><strong>Предпросмотр экрана</strong><small>Тестовая демонстрация</small>';const label=document.createElement('div');label.className='participant-name';label.textContent='Тестовая демонстрация';
 const close=document.createElement('button');close.className='focus-close-btn';close.textContent='×';close.onclick=e=>{e.stopPropagation();tile.classList.remove('focused')};
 tile.onclick=()=>{const on=!tile.classList.contains('focused');$('call-video-grid').querySelectorAll('.focused').forEach(t=>t.classList.remove('focused'));tile.classList.toggle('focused',on)};tile.append(preview,label,close);$('call-video-grid').prepend(tile);
}
function stopDevCall(){
 const state=devCall;if(!state)return;stopDevMic(state);if(screenStream){screenStream.getTracks().forEach(t=>t.stop());screenStream=null}
 if(cameraStream){cameraStream.getTracks().forEach(t=>t.stop());cameraStream=null}
 clearInterval(callTimerInterval);isInCall=false;isMuted=false;devCall=null;callChatMessages=[];localStream=null;callSettings.masterVolume=state.savedVolume;Depth.resetCall();
 BloopScenes.show('main');$('call-screen').classList.remove('dev-preview');$('dev-call-bar').classList.add('hidden');$('call-settings-panel').classList.add('hidden');$('call-chat-panel').classList.add('hidden');$('call-video-grid').textContent='';$('btn-share-screen').style.display='flex';$('btn-stop-share').style.display='none';setMuteUI(false);$('btn-camera').classList.remove('active');$('btn-camera').querySelector('span').textContent='Камера';$('btn-camera').title='Включить камеру';
}
