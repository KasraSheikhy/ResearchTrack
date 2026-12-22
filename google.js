/* Load provider code only after the user chooses a Google action. */
window.ResearchTrackGoogle = (() => {
  const loads = new Map();
  function script(url) {
    if (!loads.has(url)) loads.set(url, new Promise((resolve, reject) => {
      const node = document.createElement('script');
      node.src = url;
      node.onload = resolve;
      node.onerror = () => { loads.delete(url); reject(Error('Google could not be reached.')); };
      document.head.append(node);
    }));
    return loads.get(url);
  }
  async function token(client, scope) {
    if (!client) throw Error('Enter the OAuth web client ID in Google connection settings.');
    await script('https://accounts.google.com/gsi/client');
    return new Promise((resolve, reject) => {
      google.accounts.oauth2.initTokenClient({
        client_id: client, scope, include_granted_scopes: false,
        callback: reply => reply.access_token ? resolve(reply.access_token) : reject(Error('Google authorization declined.')),
        error_callback: () => reject(Error('Google authorization was interrupted.'))
      }).requestAccessToken();
    });
  }
  const base64 = value => btoa(Array.from(new TextEncoder().encode(value), b => String.fromCharCode(b)).join(''));
  async function send(client, to, subject, body) {
    if (/[\r\n]/.test(to + subject)) throw Error('Recipient and subject must be single-line.');
    const auth = await token(client, 'https://www.googleapis.com/auth/gmail.send');
    const raw = ['To: ' + to, 'Subject: =?UTF-8?B?' + base64(subject) + '?=', 'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8','Content-Transfer-Encoding: base64','',base64(body)].join('\r\n');
    const result = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method:'POST', headers:{Authorization:'Bearer ' + auth,'Content-Type':'application/json'},
      body:JSON.stringify({raw:base64(raw).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')})
    });
    if (!result.ok) throw Error('Gmail returned HTTP ' + result.status);
  }
  async function pick(client, key, project) {
    if (!key || !project) throw Error('Enter the Picker API key and project number in Google connection settings.');
    const auth = await token(client,'https://www.googleapis.com/auth/drive.file');
    await script('https://apis.google.com/js/api.js');
    await new Promise((resolve,reject) => gapi.load('picker',{callback:resolve,onerror:()=>reject(Error('Picker unavailable.'))}));
    return new Promise(resolve => new google.picker.PickerBuilder().addView(google.picker.ViewId.DOCS)
      .setOAuthToken(auth).setDeveloperKey(key).setAppId(project).setOrigin(location.origin)
      .setCallback(data => {
        if (data.action === 'picked') resolve(data.docs[0]);
        if (data.action === 'cancel') resolve(null);
      }).build().setVisible(true));
  }
  return {send,pick};
})();
