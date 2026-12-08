(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const core = window.FEIFEI_LEARNING_CORE;
  let user = null, progress = null, mode = 'login', busy = false, syncState = '', generation = 0;
  let pending = Promise.resolve();
  function guestProgress() {
    try { return core.normalizeState(JSON.parse(localStorage.getItem(core.STORAGE_KEY) || 'null')); }
    catch { return core.normalizeState(null); }
  }
  function render() {
    if (!$('auth-open')) return;
    $('auth-name').textContent = user?.username || '游客';
    $('auth-avatar').textContent = user?.username ? Array.from(user.username)[0].toUpperCase() : 'F';
    $('auth-open').hidden = !!user; $('auth-logout').hidden = !user;
    $('auth-status').textContent = user ? (syncState || '已登录 · 个人进度') : '学习进度保存在本机';
    $('learn-account-note').textContent = user ? `${user.username} · ${syncState || '个人学习进度'}` : '游客模式 · 进度保存在此浏览器';
    $('learn-auth-link').hidden = !!user;
  }
  async function request(action, payload) {
    try {
      const options = {cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(12_000)};
      if (action !== 'session') Object.assign(options,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload || {})});
      const response = await fetch(`/api/auth/${action}`,options);
      const data = await response.json().catch(()=>null);
      if (!response.ok || !data?.ok) {
        const error=new Error(data?.message || '账户服务暂不可用，请稍后重试。'); error.status=response.status; throw error;
      }
      return data;
    } catch (error) {
      if (error?.name==='TimeoutError') throw new Error('账户服务响应超时，请稍后重试。');
      if (error?.message==='Failed to fetch') throw new Error('无法连接账户服务，请检查网络后重试。');
      throw error;
    }
  }
  function applySession(data) {
    const previous = user?.id || null;
    user = data?.user && typeof data.user.id==='string' && typeof data.user.username==='string' ? {id:data.user.id,username:data.user.username} : null;
    progress = user ? core.normalizeState(data.progress) : null;
    if (previous !== (user?.id || null)) generation++;
    syncState = user ? '个人进度已同步' : '';
    render();
    window.dispatchEvent(new CustomEvent('feifei:auth-change',{detail:{user,progress,appearance:data?.appearance}}));
  }
  function setMessage(message) { const el=$('auth-message');el.textContent=message || '';el.hidden=!message; }
  function setMode(value) {
    if (busy) return;
    mode=value==='register'?'register':'login';
    const register=mode==='register';
    $('auth-dialog-title').textContent=register?'认识一下吧！':'欢迎回来';
    $('auth-dialog-subtitle').textContent=register?'课程演示账号，请勿使用常用密码或真实敏感信息。':'登录，继续养你的财经小猪。';
    $('auth-submit').textContent=register?'注册并登录':'登录';
    $('auth-password').autocomplete=register?'new-password':'current-password';
    $('auth-confirm-row').hidden=!register;$('auth-confirm').required=register;
    $('auth-import-row').hidden=!register || guestProgress().completed.length===0;
    document.querySelectorAll('[data-auth-mode]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.authMode===mode)));
    $('auth-password').value='';$('auth-confirm').value='';setMessage('');
  }
  function open() {setMode('login');if(!$('auth-dialog').open)$('auth-dialog').showModal();$('auth-username').focus();}
  async function submit(event) {
    event.preventDefault(); if(busy)return;
    const username=$('auth-username').value.trim(),password=$('auth-password').value;
    if (mode==='register' && password!==$('auth-confirm').value) {setMessage('两次输入的密码不一致。');return;}
    busy=true;setMessage('');$('auth-submit').disabled=true;$('auth-submit').textContent='处理中…';
    const action=mode, body={username,password};
    if (mode==='register' && !$('auth-import-row').hidden && $('auth-import').checked) body.initialProgress=guestProgress();
    try {
      const data=await request(action,body);applySession(data);$('auth-dialog').close();$('auth-password').value='';$('auth-confirm').value='';
    } catch(error) {setMessage(error?.message || '登录暂未成功，请稍后重试。');}
    finally {busy=false;$('auth-submit').disabled=false;$('auth-submit').textContent=mode==='register'?'注册并登录':'登录';}
  }
  async function logout() {
    if(!user || busy)return;
    busy=true;$('auth-logout').disabled=true;
    try{await pending;const data=await request('logout',{});applySession(data);}
    catch{syncState='退出未成功，请重试';render();}
    finally{busy=false;$('auth-logout').disabled=false;}
  }
  function saveProgress(value) {
    if(!user)return Promise.resolve(null);
    const id=user.id,epoch=generation;
    const snapshot=core.normalizeState(value);
    syncState='正在同步进度…';render();
    pending=pending.then(async()=>{
      if(user?.id!==id || generation!==epoch)return null;
      try{
        const data=await request('progress',{accountId:id,progress:snapshot});
        if(user?.id!==id || generation!==epoch)return null;
        progress=core.mergeStates(progress,data.progress);syncState='个人进度已同步';render();
        window.dispatchEvent(new CustomEvent('feifei:auth-progress',{detail:{user,progress}}));return progress;
      }catch(error){
        if(user?.id!==id || generation!==epoch)return null;
        if(error.status===401)applySession({user:null,progress:null});
        else if(error.status===409){try{const session=await request('session'); if(user?.id===id && generation===epoch)applySession(session);}catch{syncState='账号状态待刷新 · 本机已保存';render();}}
        else {syncState='同步暂未成功 · 本机已保存';render();}
        return null;
      }
    });
    return pending;
  }
  function saveAppearance(pet) {
    if(!user)return Promise.resolve(null);
    const id=user.id,epoch=generation;
    pending=pending.then(async()=>{
      if(user?.id!==id || generation!==epoch)return null;
      try {
        const data=await request('appearance',{accountId:id,pet});
        if(user?.id!==id || generation!==epoch)return null;
        syncState='桌宠外观已同步';render();return data.appearance;
      }catch(error){
        if(user?.id!==id || generation!==epoch)return null;
        syncState='外观已选择 · 云端同步未成功';render();
        return null;
      }
    });
    return pending;
  }
  window.FEIFEI_AUTH={getUser:()=>user,open,saveProgress,saveAppearance};
  if(!$('auth-form'))return;
  $('auth-open').addEventListener('click',open);$('learn-auth-link').addEventListener('click',open);$('auth-logout').addEventListener('click',logout);
  $('auth-close').addEventListener('click',()=>$('auth-dialog').close());
  $('auth-dialog').addEventListener('close',()=>{$('auth-password').value='';$('auth-confirm').value='';});
  $('auth-form').addEventListener('submit',submit);
  document.querySelectorAll('[data-auth-mode]').forEach(button=>button.addEventListener('click',()=>setMode(button.dataset.authMode)));
  render();
  function refreshSession(){
    if(busy)return;
    const epoch=generation;
    request('session').then(data=>{if(!busy && generation===epoch)applySession(data);}).catch(()=>{});
  }
  refreshSession();
  window.addEventListener('focus',refreshSession);
})();
