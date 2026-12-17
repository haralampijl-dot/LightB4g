(() => {
  const $ = (s) => document.querySelector(s);
  if (!firebase.apps.length) firebase.initializeApp(window.LIGHTB4G_FIREBASE_CONFIG);
  const auth = firebase.auth();
  const db = firebase.firestore();
  let mode = 'login', currentUser = null, currentProfile = null, selectedUser = null, activeUid = null, enteringUid = null, nextUsername = null;
  let profiles = [], usersUnsub = null, messagesUnsub = null;
  const esc = (s='') => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const say = (msg) => { $('#toast').textContent=msg; $('#toast').classList.add('show'); setTimeout(()=>$('#toast').classList.remove('show'),2800); };
  const errorText = (e) => {
    const code = e && e.code;
    const known = {
      'auth/email-already-in-use':'Этот email уже зарегистрирован.',
      'auth/invalid-email':'Проверь email.',
      'auth/weak-password':'Пароль должен содержать минимум 8 символов.',
      'auth/user-not-found':'Аккаунт не найден.',
      'auth/wrong-password':'Неверный пароль.',
      'auth/invalid-credential':'Неверный email или пароль.',
      'auth/too-many-requests':'Слишком много попыток. Попробуй позже.',
      'auth/operation-not-allowed':'Этот способ входа ещё не включён в Firebase.',
      'permission-denied':'Firebase отклонил действие. Проверь правила Firestore.',
      'failed-precondition':'Для запроса может потребоваться индекс Firestore.'
    };
    return known[code] || (e && e.message) || 'Что-то пошло не так. Попробуй ещё раз.';
  };
  function setMode(next) {
    mode=next;
    document.querySelectorAll('[data-auth-tab]').forEach(b=>b.classList.toggle('active',b.dataset.authTab===mode));
    $('#name-wrap').classList.toggle('hidden',mode!=='signup');
    $('#auth-submit').textContent=mode==='signup'?'Создать аккаунт':'Войти';
    $('#auth-password').autocomplete=mode==='signup'?'new-password':'current-password';
    $('#auth-notice').textContent='';
  }
  document.querySelectorAll('[data-auth-tab]').forEach(b=>b.addEventListener('click',()=>setMode(b.dataset.authTab)));

  function validUsername(value) {
    const username=String(value||'').trim().toLowerCase().replace(/[^a-z0-9_]/g,'');
    if(username.length<3 || username.length>24) throw new Error('Имя пользователя: 3–24 символа (латиница, цифры, _).');
    return username;
  }
  async function createProfile(user, preferredName) {
    const profileRef=db.collection('profiles').doc(user.uid);
    const existing=await profileRef.get();
    if(existing.exists) return existing.data();
    let base=preferredName || (user.email ? user.email.split('@')[0] : 'guest');
    base=String(base).toLowerCase().replace(/[^a-z0-9_]/g,'').slice(0,18) || 'guest';
    let username=base;
    for(let i=0;i<8;i++) {
      const suffix=i===0?'':'_'+Math.random().toString(36).slice(2,6);
      username=(base.slice(0,24-suffix.length)+suffix);
      const usernameRef=db.collection('usernames').doc(username);
      try {
        await db.runTransaction(async tx=>{
          const [profileSnap,nameSnap]=await Promise.all([tx.get(profileRef),tx.get(usernameRef)]);
          if(profileSnap.exists) return;
          if(nameSnap.exists) throw new Error('Имя уже занято');
          const profile={uid:user.uid,username,displayName:preferredName||base,createdAt:firebase.firestore.FieldValue.serverTimestamp()};
          tx.set(usernameRef,{uid:user.uid});
          tx.set(profileRef,profile);
        });
        const saved=await profileRef.get();
        return saved.data();
      } catch(e) { if(e.message!=='Имя уже занято') throw e; }
    }
    throw new Error('Не удалось подобрать свободное имя. Попробуй другое.');
  }
  async function enterApp(user, preferredName) {
    if(activeUid===user.uid || enteringUid===user.uid) return;
    enteringUid=user.uid;
    currentUser=user;
    currentProfile=await createProfile(user,preferredName);
    $('#auth-view').classList.add('hidden');
    $('#chat-view').classList.remove('hidden');
    $('#my-handle').textContent='@'+currentProfile.username;
    const tokenInfo=await user.getIdTokenResult();
    const isAdminCandidate=(user.email||'').toLowerCase()==='ebalainovichebalai@gmail.com';
    $('#admin-open').classList.toggle('hidden', !(isAdminCandidate || tokenInfo.claims.admin===true));
    await loadUsers();
    activeUid=user.uid; enteringUid=null;
    if(usersUnsub) usersUnsub();
    usersUnsub=db.collection('profiles').onSnapshot(snap=>{
      profiles=snap.docs.map(d=>d.data()).filter(p=>p.uid!==currentUser.uid);
      renderUsers();
    },e=>say(errorText(e)));
  }
  async function loadUsers() {
    const snap=await db.collection('profiles').get();
    profiles=snap.docs.map(d=>d.data()).filter(p=>p.uid!==currentUser.uid);
    renderUsers();
  }
  function renderUsers() {
    const q=$('#user-search').value.trim().toLowerCase();
    const found=profiles.filter(p=>(p.username+' '+(p.displayName||'')).toLowerCase().includes(q));
    $('#user-list').innerHTML=found.length?found.map(p=>'<button class="user-item '+(selectedUser?.uid===p.uid?'selected':'')+'" data-id="'+esc(p.uid)+'"><span class="avatar">'+esc((p.displayName||p.username).slice(0,1).toUpperCase())+'</span><span class="user-meta"><b>'+esc(p.displayName||p.username)+'</b><small>@'+esc(p.username)+'</small></span></button>').join(''):'<p class="muted" style="padding:12px;font-size:12px">Пользователей пока нет</p>';
    document.querySelectorAll('.user-item').forEach(b=>b.addEventListener('click',()=>openChat(b.dataset.id)));
  }
  $('#user-search').addEventListener('input',renderUsers);

  function conversationId(a,b) { return [a,b].sort().join('_'); }
  async function openChat(uid) {
    selectedUser=profiles.find(p=>p.uid===uid);
    if(!selectedUser)return;
    renderUsers();
    $('#empty-chat').classList.add('hidden');
    $('#active-chat').classList.remove('hidden');
    $('#chat-title').textContent=selectedUser.displayName||selectedUser.username;
    $('#chat-subtitle').textContent='@'+selectedUser.username;
    $('#chat-avatar').textContent=(selectedUser.displayName||selectedUser.username).slice(0,1).toUpperCase();
    if(messagesUnsub) messagesUnsub();
    const cid=conversationId(currentUser.uid,uid);
    const query=db.collection('messages').where('participants','array-contains',currentUser.uid).limit(500);
    messagesUnsub=query.onSnapshot(snap=>{
      $('#messages').innerHTML='';
      snap.docs.forEach(d=>appendMessage({id:d.id,...d.data()}));
      scrollMessages();
    },e=>say(errorText(e)));
  }
  function appendMessage(m) {
    if(!selectedUser || m.conversationId!==conversationId(currentUser.uid,selectedUser.uid))return;
    const el=document.createElement('div');
    el.className='bubble '+(m.senderId===currentUser.uid?'mine':'');
    el.dataset.messageId=m.id;
    const date=m.createdAt&&m.createdAt.toDate?m.createdAt.toDate():new Date();
    el.innerHTML=esc(m.body).replace(/\n/g,'<br>')+'<time>'+date.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})+'</time>';
    $('#messages').append(el);
  }
  function scrollMessages(){ $('#messages').scrollTop=$('#messages').scrollHeight; }

  $('#auth-form').addEventListener('submit',async e=>{
    e.preventDefault();
    const email=$('#auth-email').value.trim(),password=$('#auth-password').value,btn=$('#auth-submit');
    btn.disabled=true;
    try {
      if(mode==='signup') {
        const displayName=$('#auth-name').value.trim();
        const username=validUsername(displayName);
        nextUsername=username;
        const cred=await auth.createUserWithEmailAndPassword(email,password);
        await createProfile(cred.user,username);
        await cred.user.sendEmailVerification();
        $('#auth-notice').textContent='Аккаунт создан. Письмо для подтверждения отправлено на почту.';
      } else {
        const cred=await auth.signInWithEmailAndPassword(email,password);
        await enterApp(cred.user);
      }
    } catch(err) { $('#auth-notice').textContent=errorText(err); }
    finally { btn.disabled=false; }
  });
  $('#guest-submit').addEventListener('click',async()=>{
    let username;
    try { username=validUsername($('#guest-name').value); }
    catch(e){$('#auth-notice').textContent=e.message;return;}
    const btn=$('#guest-submit');btn.disabled=true;btn.textContent='Создаём аккаунт…';
    try {
      nextUsername=username;
      await auth.signInAnonymously();
    } catch(err) { $('#auth-notice').textContent=errorText(err); }
    finally {btn.disabled=false;btn.textContent='Продолжить без email';}
  });

  $('#message-form').addEventListener('submit',async e=>{
    e.preventDefault();
    if(!selectedUser)return;
    const input=$('#message-input'),body=input.value.trim();
    if(!body)return;
    input.disabled=true;
    try {
      await db.collection('messages').add({
        conversationId:conversationId(currentUser.uid,selectedUser.uid),
        participants:[currentUser.uid,selectedUser.uid],
        senderId:currentUser.uid,recipientId:selectedUser.uid,body,
        createdAt:firebase.firestore.FieldValue.serverTimestamp()
      });
      input.value='';input.focus();
    } catch(err) {say(errorText(err));}
    finally {input.disabled=false;}
  });

  $('#settings-open').addEventListener('click',()=>{
    $('#settings-display').value=currentProfile.displayName||'';
    $('#settings-username').value=currentProfile.username||'';
    $('#settings-notice').textContent='';
    $('#settings-dialog').showModal();
  });
  $('#settings-form').addEventListener('submit',async e=>{
    e.preventDefault();
    const displayName=$('#settings-display').value.trim();
    let username;
    try {username=validUsername($('#settings-username').value);}
    catch(err){$('#settings-notice').textContent=err.message;return;}
    const profileRef=db.collection('profiles').doc(currentUser.uid);
    const oldName=currentProfile.username;
    try {
      await db.runTransaction(async tx=>{
        const newRef=db.collection('usernames').doc(username);
        const newSnap=await tx.get(newRef);
        if(username!==oldName && newSnap.exists) throw new Error('Это имя пользователя уже занято.');
        if(username!==oldName) {
          tx.set(newRef,{uid:currentUser.uid});
          tx.delete(db.collection('usernames').doc(oldName));
        }
        tx.update(profileRef,{username,displayName,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
      });
      const snap=await profileRef.get();currentProfile=snap.data();
      $('#my-handle').textContent='@'+currentProfile.username;
      $('#settings-notice').textContent='Профиль сохранён.';
      await loadUsers();
    } catch(err){$('#settings-notice').textContent=errorText(err);}
  });
  $('#resend-confirm').addEventListener('click',async()=>{
    if(!currentUser.email){$('#settings-notice').textContent='У гостевого аккаунта нет email.';return;}
    try {await currentUser.sendEmailVerification();$('#settings-notice').textContent='Письмо отправлено, проверь почту.';}
    catch(err){$('#settings-notice').textContent=errorText(err);}
  });
  $('#password-form').addEventListener('submit',async e=>{
    e.preventDefault();
    try {await currentUser.updatePassword($('#new-password').value);$('#settings-notice').textContent='Пароль обновлён.';e.target.reset();}
    catch(err){$('#settings-notice').textContent=errorText(err);}
  });
  $('#logout').addEventListener('click',async()=>{
    if(usersUnsub)usersUnsub();if(messagesUnsub)messagesUnsub();
    await auth.signOut();location.reload();
  });
  async function adminRequest(action, extra={}) {
    const token=await currentUser.getIdToken();
    const response=await fetch('/.netlify/functions/admin',{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},
      body:JSON.stringify({action,...extra})
    });
    const data=await response.json().catch(()=>({error:'Сервер вернул некорректный ответ.'}));
    if(!response.ok) throw new Error(data.error||'Ошибка администратора.');
    return data;
  }
  async function renderAdmin() {
    const root=$('#admin-content');
    root.innerHTML='<p class="muted">Проверяем права администратора…</p>';
    try {
      const tokenInfo=await currentUser.getIdTokenResult(true);
      if(tokenInfo.claims.admin!==true) {
        if((currentUser.email||'').toLowerCase()!=='ebalainovichebalai@gmail.com') {
          root.innerHTML='<p class="notice">У этого аккаунта нет прав администратора.</p>';return;
        }
        root.innerHTML='<div class="admin-lock"><h3>Активация администратора</h3><p class="muted">Подтверди права одноразовым секретом, который будет храниться только в настройках Netlify.</p><form id="admin-bootstrap-form"><label>Секрет активации<input id="admin-setup-secret" type="password" minlength="24" autocomplete="off" required placeholder="Секрет из Netlify"></label><button class="primary wide" type="submit">Активировать админ-доступ</button></form><p id="admin-message" class="notice"></p></div>';
        $('#admin-bootstrap-form').addEventListener('submit',async e=>{
          e.preventDefault();
          const button=e.submitter;button.disabled=true;
          try {
            await adminRequest('bootstrap',{setupSecret:$('#admin-setup-secret').value});
            await currentUser.getIdToken(true);
            say('Админ-доступ активирован.');
            await renderAdmin();
          } catch(err) {$('#admin-message').textContent=err.message;}
          finally {button.disabled=false;}
        });
        return;
      }
      const data=await adminRequest('overview');
      const options=data.users.map(u=>'<option value="'+esc(u.uid)+'">'+esc(u.displayName)+' (@'+esc(u.username)+')</option>').join('');
      root.innerHTML=
        '<div class="admin-stats"><div class="stat"><span class="muted">Пользователей</span><b>'+data.totalUsers+'</b></div><div class="stat"><span class="muted">Подарков в списке</span><b>'+data.gifts.length+'</b></div></div>'+
        '<section class="admin-section"><h3>Управление Stars</h3><form id="admin-stars-form"><label>Пользователь<select id="admin-stars-user" required>'+options+'</select></label><label>Изменение Stars<input id="admin-stars-delta" type="number" min="-100000" max="100000" step="1" required placeholder="Например, 100"></label><button class="primary wide" type="submit">Изменить баланс</button></form></section>'+
        '<section class="admin-section"><h3>Выдать коллекционный NFT-подарок</h3><p class="muted small-note">Подарок будет записан внутри LightB4g; это внутриигровой предмет, не выпуск в блокчейне.</p><form id="admin-gift-form"><label>Получатель<select id="admin-gift-user" required>'+options+'</select></label><label>Название<input id="admin-gift-title" maxlength="60" required placeholder="Название подарка"></label><label>Описание<input id="admin-gift-description" maxlength="300" placeholder="Описание (необязательно)"></label><button class="primary wide" type="submit">Выдать подарок</button></form></section>'+
        '<section class="admin-section"><h3>Пользователи</h3><div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Имя</th><th>Stars</th></tr></thead><tbody>'+data.users.map(u=>'<tr><td>'+esc(u.displayName)+'<br><span class="muted">@'+esc(u.username)+'</span></td><td>'+u.stars+'</td></tr>').join('')+'</tbody></table></div></section>'+
        '<p id="admin-message" class="notice" role="status"></p><button id="admin-refresh" class="secondary wide" type="button">Обновить данные</button>';
      $('#admin-stars-form').addEventListener('submit',async e=>{
        e.preventDefault();const button=e.submitter;button.disabled=true;
        try {const result=await adminRequest('setStars',{uid:$('#admin-stars-user').value,delta:Number($('#admin-stars-delta').value)});$('#admin-message').textContent='Баланс обновлён: '+result.balance+' Stars.';await renderAdmin();}
        catch(err){$('#admin-message').textContent=err.message;button.disabled=false;}
      });
      $('#admin-gift-form').addEventListener('submit',async e=>{
        e.preventDefault();const button=e.submitter;button.disabled=true;
        try {await adminRequest('issueGift',{recipientUid:$('#admin-gift-user').value,title:$('#admin-gift-title').value,description:$('#admin-gift-description').value});$('#admin-message').textContent='Подарок выдан.';await renderAdmin();}
        catch(err){$('#admin-message').textContent=err.message;button.disabled=false;}
      });
      $('#admin-refresh').addEventListener('click',renderAdmin);
    } catch(err) {root.innerHTML='<p class="notice">'+esc(err.message)+'</p><button id="admin-retry" class="secondary wide" type="button">Повторить</button>';$('#admin-retry').addEventListener('click',renderAdmin);}
  }
  $('#admin-open').addEventListener('click',()=>{ $('#admin-dialog').showModal(); renderAdmin(); });

  auth.onAuthStateChanged(async user=>{
    if(!user)return;
    try {const preferred=nextUsername; nextUsername=null; await enterApp(user,preferred);}
    catch(err){enteringUid=null; say(errorText(err));}
  });
})();