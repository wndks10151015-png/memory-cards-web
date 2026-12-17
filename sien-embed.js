(() => {
  if(new URLSearchParams(location.search).get('embedded')!=='obsidian'||window.parent===window)return;
  document.documentElement.classList.add('sien-embedded');
  const saves=new Map(),exchanges=new Map();
  function connectNotes(event,data){
    if(data.translationNotes!==connectionRequest||!['app://obsidian.md','capacitor://localhost','http://localhost','https://localhost'].includes(event.origin))return;
    window.SienTranslationHost={
      localOnly:data.localOnly===true,
      account:data.localOnly===true?data.localAccount:null,
      cards:data.cardVault===true?query=>new Promise((resolve,reject)=>{
        const requestId=crypto.randomUUID();
        const timer=setTimeout(()=>{exchanges.delete(requestId);reject(Error('볼트 응답 지연'));},90000);
        exchanges.set(requestId,d=>{
          clearTimeout(timer);
          if(d.ok)resolve(d.value);else reject(Error('볼트 동기화 파일을 기다리고 있습니다.'));
        });
        parent.postMessage({type:'sien-cards',session:connectionRequest,requestId,query},event.origin);
      }):null,
      exchange:data.vaultExchange===1?query=>new Promise((resolve,reject)=>{
        const requestId=crypto.randomUUID();
        const timer=setTimeout(()=>{exchanges.delete(requestId);reject(Error('볼트 응답 지연'));},30000);
        exchanges.set(requestId,d=>{
          clearTimeout(timer);
          if(d.ok)resolve(d.value);else reject(Error('볼트 기록을 확인하지 못했습니다.'));
        });
        parent.postMessage({type:'sien-vault-exchange',session:connectionRequest,requestId,query:data.localOnly?{...query,version:2}:query},event.origin);
      }):null,
      dictionary:data.translationDictionary===true,
      remove:data.translationRemoval===true?expression=>new Promise((resolve,reject)=>{
        const requestId=crypto.randomUUID();
        const timer=setTimeout(()=>{
          saves.delete(requestId);
          reject(Error('삭제 결과를 받지 못했습니다. 노트를 확인해 주세요.'));
        },120000);
        saves.set(requestId,d=>{
          clearTimeout(timer);
          if(d.ok&&(d.cancelled||['trash','restore','partial','missing','unchanged'].includes(d.mode)))resolve(d);
          else reject(Error(d.message||'노트를 변경하지 못했습니다.'));
        });
        parent.postMessage({type:'sien-remove-translation',requestId,session:connectionRequest,expression},event.origin);
      }):null,
      checkTitles(items){
        parent.postMessage({type:'sien-check-translation-titles',session:connectionRequest,items},event.origin);
      },
      save(expression){
        return new Promise((resolve,reject)=>{
          const requestId=crypto.randomUUID();
          const timer=setTimeout(()=>{
            saves.delete(requestId);
            reject(Error('옵시디언에서 저장 결과를 받지 못했습니다. 노트를 확인한 뒤 다시 저장해 주세요.'));
          },15000);
          saves.set(requestId,d=>{
            clearTimeout(timer);
            const name=expression.autoLemma&&typeof d.lemma==='string'&&/^[\p{Script=Han}ぁ-ゖァ-ヺ々ーゝゞヽヾヶ・]{1,40}$/u.test(d.lemma)?d.lemma:expression.target;
            if(d.ok&&d.path==='일본어/'+name+'.md'&&(!d.lemma||name===d.lemma))resolve(d);
            else reject(Error(d.message||'일본어 노트를 저장하지 못했습니다.'));
          });
          parent.postMessage({type:'sien-save-translation',requestId,session:connectionRequest,expression},event.origin);
        });
      },
    };
    if(data.localOnly){
      const h=window.SienTranslationHost;
      if(h.exchange)h.exchange.localOnly=true;
      const cfg=getGistConfig(),a=h.account;
      if(a&&(cfg?.gistId&&cfg.gistId!==a.gistId||cfg?.username&&cfg.username.toLowerCase()!==a.username.toLowerCase()))window.sienAccountMismatch=true;
      finishConnection();
      if(window.sienBootComplete&&a&&!window.sienAccountMismatch)window.dispatchEvent(new Event('sien-library-connected'));
    }
    if(data.cardVault&&navigator.serviceWorker&&!window.sienVaultShell){
      window.sienVaultShell=navigator.serviceWorker.register('./sien-vault-worker.js',{scope:'./?embedded=obsidian',updateViaCache:'none'}).catch(()=>null);
    }
    parent.postMessage({type:'sien-translation-ready',session:connectionRequest},event.origin);
    window.dispatchEvent(new Event('sien-translation-connected'));
  }


  let host=null,pending=null;
  const connectionRequest=crypto.randomUUID();let finishConnection,waitingForHost=true;
  window.SienHostConnection=new Promise(resolve=>{finishConnection=()=>{waitingForHost=false;resolve();};setTimeout(finishConnection,2000);});
  async function receiveConnection(d){
    const value=d.connection;
    if(d.requestId!==connectionRequest||!value||typeof value.token!=='string'||!value.token||value.token.length>512||!/^[A-Za-z0-9_]+$/.test(value.token)||!/^[a-f0-9]{32}$/.test(value.gistId||'')||!/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(value.username||''))return;
    const initial=waitingForHost,changed=await SienApp.setHostConnection(value);
    if(changed===null){
      window.sienAccountMismatch=true;finishConnection();toast('현재 학습 계정과 Obsidian의 연결이 다릅니다. 기존 기록을 보호하기 위해 자동 변경하지 않았습니다.');return;
    }
    finishConnection();if(!changed||initial)return;
    // The initial boot owns its first download. Later rotations use the existing
    // journal transport and retain its cooldown, outbox and single-flight guard.
    if(window.sienBootComplete)await executeGistSync(true);
    else window.addEventListener('sien-boot-complete',()=>{void executeGistSync(true);},{once:true});
  }
  // Keep the study tab contained. Only the parent plugin can open a linked note.
  window.open=()=>{toast('학습 탭에서는 외부 창을 열지 않습니다.');return null;};
  const nativeRender=SienRender.render;
  function decorate(el,card,side){
    if(!host||side!=='f'||el.id!=='cFront'||card.sien?.v!==1||el.querySelector('.sien-source-word'))return;
    const title=String(card.front||card.q||'').split('\n')[0];
    if(!title||!card.id)return;
    const range=document.createRange();range.setStart(el,0);
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let left=title.length,node;
    while((node=walker.nextNode())){if(left<=node.length){range.setEnd(node,left);break;}left-=node.length;}
    if(!node)return;
    const button=document.createElement('button');button.type='button';button.className='sien-source-word';button.dataset.cardId=card.id;
    button.title=host.mobile?'이 기기의 원본 노트 편집 · 상단 학습 버튼으로 돌아오기':'Obsidian 원본 노트를 별도 탭에서 편집';
    button.setAttribute('aria-label',title+' — Obsidian 원본 편집');
    const word=document.createElement('span');word.className='sien-source-title';word.append(range.extractContents());
    const hint=document.createElement('span');hint.className='sien-source-hint';hint.textContent='원본 편집';hint.setAttribute('aria-hidden','true');
    button.append(word,hint);range.insertNode(button);
  }
  SienRender.render=(el,card,side)=>{nativeRender(el,card,side);decorate(el,card,side);};
  function refresh(){
    const c=cur();if(!c||!$('scrSolve').classList.contains('on'))return;
    const scroller=$('cardScroll'),top=scroller?.scrollTop;
    SienRender.render($('cFront'),c,'f');fillBack(c);
    if(scroller&&top!==undefined)scroller.scrollTop=top;
  }
  function resumeOwnPause(){if(pending?.paused&&pauseAt)resumeSession();pending=null;if(document.activeElement?.matches('.sien-source-word'))document.activeElement.blur();}
  document.addEventListener('click',e=>{
    const button=e.target.closest?.('.sien-source-word');
    if(button){
      e.preventDefault();e.stopImmediatePropagation();
      if(pending||!host)return;
      const card=cur();if(!card||card.id!==button.dataset.cardId)return;
      pending={requestId:crypto.randomUUID(),cardId:card.id,paused:!pauseAt};
      if(pending.paused)pauseSession();
      parent.postMessage({type:'sien-open-note',requestId:pending.requestId,cardId:card.id},host.origin==='null'?'*':host.origin);
      return;
    }
    const a=e.target.closest?.('a[href]');if(!a)return;
    const u=new URL(a.href,location.href);
    if(u.origin!==location.origin||a.target==='_blank'){e.preventDefault();e.stopImmediatePropagation();toast('학습 탭에서는 외부 사이트로 이동하지 않습니다.');}
  },true);
  window.addEventListener('message',async event=>{
    if(event.source!==parent)return;
    const d=event.data;
    if(d?.type==='sien-study-host'&&d.sourceEditing===true){
      host={origin:event.origin,mobile:d.mobile===true};
      connectNotes(event,d);
      const c=cur();if(c)decorate($('cFront'),c,'f');return;
    }
    if(!host||event.origin!==host.origin)return;
    if((d?.type==='sien-cards-result'||d?.type==='sien-vault-result')&&d.session===connectionRequest){
      const done=exchanges.get(d.requestId);
      if(done){exchanges.delete(d.requestId);done(d);}
      return;
    }
    if(d?.type==='sien-translation-result'&&d.session===connectionRequest){
      const done=saves.get(d.requestId);
      if(done){saves.delete(d.requestId);done(d)}
      return;
    }
    if(d?.type==='sien-browser-exchange'&&d.session===connectionRequest&&window.SienTranslationHost?.localOnly){
      let ok=false;
      try{
        // The manual command can open a new study tab. The host handshake
        // precedes loading cached grades and merging the first vault snapshot.
        if(!window.sienBootComplete)await new Promise((resolve,reject)=>{
          const ready=()=>{clearTimeout(timer);resolve();};
          const timer=setTimeout(()=>{window.removeEventListener('sien-boot-complete',ready);reject(Error('학습 기록 확인 대기'));},90000);
          window.addEventListener('sien-boot-complete',ready,{once:true});
        });
        if(window.sienAccountMismatch)throw Error('학습 기록 확인 대기');
        if(d.action==='prepare'){
          ok=!!(await SienApp.sync())&&!Object.keys(localStorage).some(k=>k.startsWith('sien-pending-v1:'));
        }else if(d.action==='practice'){
          const m=await import('./sien-translation.js?v=20261217-14');
          await m.exchangeBrowser(d.connection);
          ok=!!(await SienApp.sync());
        }
      }catch{}
      parent.postMessage({type:'sien-browser-result',session:connectionRequest,requestId:d.requestId,ok},event.origin);
      return;
    }
    if(d?.type==='sien-study-connection'&&!window.SienTranslationHost?.localOnly){await receiveConnection(d);return;}
    if(d?.type==='sien-translation-titles'&&d.session===connectionRequest&&Array.isArray(d.items)){
      window.dispatchEvent(new CustomEvent('sien-translation-titles',{detail:d.items}));return;
    }
    if(d?.type==='sien-note-result'&&d.requestId===pending?.requestId&&d.status==='error'){
      resumeOwnPause();toast(d.message||'원본 노트를 열지 못했습니다.');return;
    }
    if(d?.type==='sien-note-returned'&&d.requestId===pending?.requestId){resumeOwnPause();return;}
    if(d?.type==='sien-note-refresh'||d?.type==='sien-note-published'&&Array.isArray(d.cardIds)&&d.cardIds.includes(cur()?.id)){
      await SienApp.sync();
      refresh();
    }
  });
  parent.postMessage({type:'sien-study-ready',connectionRequest},'*');
})();

