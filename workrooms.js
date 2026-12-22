(() => {
  'use strict';

  const list = value => Array.isArray(value) ? value : [];
  const encode = bytes => btoa(Array.from(new Uint8Array(bytes), byte => String.fromCharCode(byte)).join(''));
  const decode = value => Uint8Array.from(atob(value), character => character.charCodeAt(0));
  const encoder = new TextEncoder();
  const inkColors = ['#182737', '#285ac7', '#ba3446', '#168271'];

  async function noteKey(passphrase, salt) {
    const material = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256'},
      material, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
  }

  async function encrypt(html, key, salt) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({name: 'AES-GCM', iv}, key, encoder.encode(html));
    return {salt, iv: encode(iv), data: encode(data)};
  }

  function sanitize(html) {
    const template = document.createElement('template');
    template.innerHTML = String(html ?? '');
    const allowed = new Set('A B BLOCKQUOTE BR DIV EM FONT H1 H2 H3 HR I IMG LI OL P PRE S SPAN STRONG TABLE TBODY TD TH THEAD TR U UL'.split(' '));
    for (const element of template.content.querySelectorAll('*')) {
      if (!allowed.has(element.tagName)) {
        if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'SVG', 'MATH'].includes(element.tagName)) element.remove();
        else element.replaceWith(...element.childNodes);
        continue;
      }
      const href = element.getAttribute('href');
      const src = element.getAttribute('src') || '';
      const dir = element.getAttribute('dir');
      const color = element.getAttribute('color');
      for (const attribute of Array.from(element.attributes)) element.removeAttribute(attribute.name);
      if (['ltr', 'rtl', 'auto'].includes(dir)) element.setAttribute('dir', dir);
      if (element.tagName === 'FONT' && /^#[0-9a-f]{6}$/i.test(color || '')) element.setAttribute('color', color);
      if (element.tagName === 'A' && /^https?:\/\//i.test(href || '')) {
        element.setAttribute('href', href);
        element.target = '_blank';
        element.rel = 'noopener noreferrer';
      }
      if (element.tagName === 'IMG') {
        if (/^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(src)) element.src = src;
        else element.remove();
      }
    }
    return template.innerHTML;
  }

  function create(host) {
    const {esc, uid, niceDate, safeUrl, notify} = host;
    const empty = message => `<p class="text-muted">${message}</p>`;
    const button = (label, action, id = '') => `<button type="button" class="btn btn-small" data-room-action="${action}" data-room-id="${esc(id)}">${label}</button>`;
    const field = (name, label, type = 'text', required = '') =>
      `<label class="form-field">${label}<input class="input" name="${name}" type="${type}" ${required}></label>`;
    const panel = (title, body) => `<section class="panel"><div class="panel-head"><h2>${title}</h2></div><div class="panel-body">${body}</div></section>`;
    const roomKey = (kind, id) => kind + ':' + id;
    const owner = key => {
      const [kind, ...idParts] = String(key).split(':');
      const id = idParts.join(':');
      if (!['application', 'contact'].includes(kind)) return null;
      return list(host.state()[kind === 'application' ? 'applications' : 'contacts']).find(item => item.id === id);
    };
    const label = key => owner(key)?.name || 'General';
    const rooms = () => list(host.state().rooms);
    const events = () => list(host.state().events);
    const roomFor = key => rooms().find(room => room?.key === key);
    let activeKey = '';
    let activeTab = 'notes';
    let activeNote = '';
    let activeFile = '';
    let unlocked = null;
    let previewUrl = '';
    let discoverTab = 'opportunities';
    let personQuery = '';
    let draft = null;

    function commit(fields, repaint = true) {
      if (!host.commit(fields)) return false;
      if (repaint) host.render();
      return true;
    }

    function updateRoom(room, fields, repaint = true) {
      return commit({rooms: rooms().map(item => item === room ? {...room, ...fields} : item)}, repaint);
    }

    function updateNote(room, note, fields, repaint = true) {
      return updateRoom(room, {notes: list(room.notes).map(item => item === note ? {...note, ...fields} : item)}, repaint);
    }

    function open(key) {
      if (!owner(key)) return;
      if (!roomFor(key) && !commit({rooms: [...rooms(), {key, mode: 'room', notes: [], files: [], strokes: [], sources: []}]}, false)) return;
      if (key !== activeKey) {
        activeKey = key;
        activeTab = 'notes';
        activeNote = '';
        activeFile = '';
        unlocked = null;
        draft = null;
      }
      host.navigate('workroom');
    }

    function roomButton(kind, id) {
      const key = roomKey(kind, id);
      return button(roomFor(key)?.mode === 'lab' ? 'WorkLab' : 'WorkRoom', 'open', key);
    }

    function roomList() {
      const cards = rooms().filter(room => room && owner(room.key)).map(room =>
        `<div class="list-task"><div><strong>${esc(label(room.key))}</strong><div class="tiny text-muted">${room.mode === 'lab' ? 'WorkLab' : 'WorkRoom'}</div></div>${button('Open', 'open', room.key)}</div>`);
      return host.pageHead('', 'WorkRooms & WorkLabs', 'Open an application or contact to create a WorkRoom.') +
        panel('Your workspaces', cards.join('') || empty('No WorkRooms yet.'));
    }

    function renderRoom() {
      const room = roomFor(activeKey);
      if (!room || !owner(activeKey)) return roomList();
      const tabs = ['notes', 'files', 'tasks', 'calendar', 'whiteboard', ...(room.mode === 'lab' ? ['research'] : [])];
      const controls = room.mode === 'lab' ? '' : button('Convert to WorkLab', 'upgrade');
      return host.pageHead('', label(room.key), room.mode === 'lab' ? 'WorkLab' : 'WorkRoom', controls) +
        `<nav class="room-tabs" aria-label="WorkRoom sections">${tabs.map(tab =>
          `<button class="btn ${activeTab === tab ? 'btn-accent' : ''}" aria-pressed="${activeTab === tab}" data-room-action="tab" data-room-id="${tab}">${tab[0].toUpperCase() + tab.slice(1)}</button>`).join('')}</nav>` +
        ({notes: notesPanel, files: filesPanel, tasks: tasksPanel, calendar: calendarPanel, whiteboard: whiteboardPanel, research: researchPanel}[activeTab] || notesPanel)(room);
    }

    function notesPanel(room) {
      const notes = list(room.notes);
      const note = notes.find(item => item.id === activeNote) || notes[0];
      activeNote = note?.id || '';
      const cards = notes.map(item => button(esc(item.title) + (item.sealed ? ' 🔒' : ''), 'note', item.id)).join('');
      const sidebar = `<div class="room-note-tabs">${button('+ New note', 'new-note')}${cards}</div>`;
      if (!note) return panel('Notes', sidebar + empty('Create a note for an email, motivation letter, or research draft.'));
      if (note.sealed && unlocked?.id !== note.id) {
        return panel('Notes', sidebar + `<form class="room-form" data-room-form="unlock">${field('passphrase', 'Note passphrase', 'password', 'required autocomplete="off"')}<button class="btn btn-accent">Unlock</button></form>`);
      }
      const working = draft?.id === note.id ? draft : note;
      const theme = ['white', 'black', 'blue'].includes(working.theme) ? working.theme : 'white';
      const html = draft?.id === note.id ? draft.html : (note.sealed ? unlocked.html : note.html);
      const tools = [['Bold','bold'], ['Italic','italic'], ['Underline','underline'], ['Heading','heading'],
        ['Bullets','insertUnorderedList'], ['Numbering','insertOrderedList'], ['Table','table'], ['Link','link'],
        ['Choose PlanNet action','choose-plannet'], ['Insert action link','plannet'], ['Image','image'], ['RTL','rtl'], ['LTR','ltr'], ['Undo','undo'], ['Redo','redo']];
      return panel('Notes', sidebar + `<div class="room-editor-controls">
        <input id="room-note-title" class="input" aria-label="Note title" value="${esc(working.title)}" maxlength="150">
        <select id="room-note-theme" class="select" aria-label="Page color">
          ${['white','black','blue'].map(color => `<option ${color === theme ? 'selected' : ''}>${color}</option>`).join('')}
        </select>
        ${button('Save note', 'save-note')}
        ${button(note.sealed ? 'Save & lock' : 'Protect with passphrase', 'lock-note')}
        ${button('Delete note', 'delete-note')}
      </div>
      <div class="room-toolbar" aria-label="Formatting">${tools.map(([name, command]) => button(name, 'format', command)).join('')}
      <label>Text color <input type="color" id="room-text-color" value="#285ac7"></label></div>
      <input type="file" id="room-note-image" accept="image/png,image/jpeg,image/gif,image/webp" hidden>
      <div id="room-editor" class="room-editor room-paper-${theme}" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Note body" dir="auto">${sanitize(html)}</div>`);
    }

    function currentDraft() {
      const editor = document.querySelector('#room-editor');
      if (editor) {
        draft = {id: activeNote, title: document.querySelector('#room-note-title').value,
          theme: document.querySelector('#room-note-theme').value, html: sanitize(editor.innerHTML)};
      }
      return draft?.id === activeNote ? draft : null;
    }

    async function saveNote(lock = false) {
      const room = roomFor(activeKey);
      const note = list(room?.notes).find(item => item.id === activeNote);
      const details = currentDraft();
      if (!note || !details) return false;
      const {html, title, theme} = details;
      let {sealed} = note;
      let openNote = unlocked;
      if (sealed || lock) {
        if (!globalThis.crypto?.subtle) throw Error('Use HTTPS or localhost to protect notes.');
        if (!sealed) {
          const passphrase = prompt('Set a note passphrase with at least 10 characters. Keep it to reopen the note.');
          if (!passphrase) return false;
          if (passphrase.length < 10) throw Error('Choose at least 10 characters.');
          if (prompt('Confirm the note passphrase.') !== passphrase) throw Error('Passphrases did not match.');
          const salt = crypto.getRandomValues(new Uint8Array(16));
          const key = await noteKey(passphrase, salt);
          openNote = {id: note.id, key};
          sealed = {salt: encode(salt)};
        }
        sealed = await encrypt(html, openNote.key, sealed.salt);
      }
      if (roomFor(activeKey) !== room || activeNote !== note.id) return false;
      if (!updateNote(room, note, {title: title.trim() || 'Untitled note', theme, html: sealed ? '' : html, sealed}, false)) return false;
      draft = null;
      unlocked = sealed && !lock ? {...openNote, html} : null;
      host.render();
      notify(lock ? 'Note locked' : 'Note saved');
      return true;
    }

    function tasksFor(room) {
      const item = owner(room.key);
      return host.state().tasks.filter(task => task.roomKey === room.key ||
        (!task.roomKey && room.key.startsWith('application:') &&
          (task.applicationId ? task.applicationId === item.id : item.programId && task.programId === item.programId)));
    }

    function tasksPanel(room) {
      const tasks = tasksFor(room).slice().sort((a, b) => Number(a.done) - Number(b.done) || (a.due || '9999').localeCompare(b.due || '9999'));
      return panel('Tasks', `<form class="room-form" data-room-form="task">
        ${field('title', 'Task', 'text', 'required maxlength="200"')}${field('due', 'Due date', 'date')}
        <button class="btn btn-accent">Add task</button></form>` +
        (tasks.map(task => `<div class="list-task"><input type="checkbox" aria-label="Mark task complete" data-task-check="${esc(task.id)}" ${task.done ? 'checked' : ''}>
          <div class="${task.done ? 'done-text' : ''}">${esc(task.title)} <small class="text-muted">${task.due ? esc(niceDate(task.due)) : ''}</small></div>
          <button class="btn btn-small" data-action="edit-task" data-id="${esc(task.id)}">Edit</button></div>`).join('') || empty('No tasks yet.')));
    }

    function calendarPanel(room) {
      const item = owner(room.key);
      const date = room.key.startsWith('application:') ? host.deadline(item) : item.nextFollowUp;
      const items = events().filter(event => event?.roomKey === room.key).map(event => ({
        title: event.title, date: event.date, action: button('Remove', 'delete-event', event.id)
      }));
      if (date) items.push({title: room.key.startsWith('application:') ? 'Application deadline' : 'Contact follow-up', date});
      for (const task of tasksFor(room).filter(task => task.due && !task.done)) items.push({title: task.title, date: task.due});
      return panel('Calendar', `<form class="room-form" data-room-form="event">
        ${field('title', 'Event title', 'text', 'required maxlength="200"')}${field('date', 'Date', 'date', 'required')}
        <button class="btn btn-accent">Add event</button></form>` +
        (items.sort((a, b) => a.date.localeCompare(b.date)).map(event => `<div class="list-task"><div><strong>${esc(event.title)}</strong>
          <div class="tiny text-muted">${esc(niceDate(event.date))}</div></div>${event.action || ''}</div>`).join('') || empty('No scheduled items yet.')));
    }

    const fileTypes = {pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
      gif: 'image/gif', webp: 'image/webp', txt: 'text/plain', md: 'text/plain', csv: 'text/plain',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};
    const fileType = name => fileTypes[String(name).split('.').pop().toLowerCase()];
    const fileData = file => typeof file?.data === 'string' && /^[a-z0-9+/=]*$/i.test(file.data) && file.data.length <= 1400000;
    const readFile = file => new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = () => reject(Error('File could not be read.'));
      reader.readAsDataURL(file);
    });

    function filesPanel(room) {
      const files = list(room.files).filter(file => fileData(file) && fileType(file.name));
      return panel('Files', `<form class="room-form" data-room-form="new-file">
        ${field('filename','New text filename','text','required maxlength="160"')}<button class="btn">Create text file</button></form><label class="form-field">Attach a file up to 1 MB
        <input type="file" id="room-attachment" class="input" accept=".pdf,.docx,.txt,.md,.csv,.png,.jpg,.jpeg,.gif,.webp"></label>` +
        (files.map(file => `<div class="list-task"><div>${esc(file.name)}</div><div class="row wrap">
          ${button('Preview', 'preview', file.id)}${button('Download', 'download', file.id)}${button('Remove', 'delete-file', file.id)}
        </div></div>`).join('') || empty('No attachments yet.')) +
        (activeFile ? '<div id="room-file-preview" class="room-file-preview" aria-live="polite"></div>' : ''));
    }

    async function docxText(bytes) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const decoder = new TextDecoder();
      const startsAt = Math.max(0, bytes.length - 65557);
      for (let end = bytes.length - 22; end >= startsAt; end--) {
        if (view.getUint32(end, true) !== 0x06054b50) continue;
        const count = view.getUint16(end + 10, true);
        let cursor = view.getUint32(end + 16, true);
        for (let entry = 0; entry < count && cursor + 46 <= bytes.length; entry++) {
          if (view.getUint32(cursor, true) !== 0x02014b50) break;
          const length = view.getUint16(cursor + 28, true);
          const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + length));
          if (name === 'word/document.xml') {
            const offset = view.getUint32(cursor + 42, true);
            const size = view.getUint32(cursor + 20, true);
            const method = view.getUint16(cursor + 10, true);
            if (view.getUint32(cursor + 24, true) > 2000000 || view.getUint16(cursor + 8, true) & 1 ||
                view.getUint32(offset, true) !== 0x04034b50 || ![0, 8].includes(method)) break;
            const start = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
            if (start + size > bytes.length) break;
            const packed = bytes.subarray(start, start + size);
            let unpacked = packed;
            if (method === 8) {
              const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
              const chunks = [];
              let total = 0;
              for (;;) {
                const {value, done} = await reader.read();
                if (done) break;
                total += value.length;
                if (total > 2000000) {
                  await reader.cancel();
                  throw Error('Document exceeds the preview limit.');
                }
                chunks.push(value);
              }
              unpacked = new Uint8Array(await new Blob(chunks).arrayBuffer());
            }
            const xml = new DOMParser().parseFromString(decoder.decode(unpacked), 'application/xml');
            const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
            return Array.from(xml.getElementsByTagNameNS(ns, 'p'), paragraph =>
              Array.from(paragraph.getElementsByTagNameNS(ns, 't'), node => node.textContent).join('')).join('\n');
          }
          cursor += 46 + length + view.getUint16(cursor + 30, true) + view.getUint16(cursor + 32, true);
        }
        break;
      }
      throw Error('This Word document could not be previewed.');
    }

    async function preview(file, target) {
      const type = fileType(file.name);
      const bytes = decode(file.data);
      if (type === 'text/plain') {
        const form = document.createElement('form');
        form.dataset.roomForm = 'edit-file';
        form.dataset.file = file.id;
        form.className = 'stack';
        form.innerHTML = '<label class="form-field">File contents<textarea class="textarea" dir="auto" rows="14" name="contents"></textarea></label><button class="btn btn-accent">Save file</button>';
        form.elements.contents.value = new TextDecoder().decode(bytes);
        target.append(form);
        return;
      }
      if ( file.name.toLowerCase().endsWith('.docx')) {
        const text = document.createElement('pre');
        text.dir = 'auto';
        text.textContent = type === 'text/plain' ? new TextDecoder().decode(bytes) : await docxText(bytes);
        target.append(text);
        return;
      }
      previewUrl = URL.createObjectURL(new Blob([bytes], {type}));
      const element = document.createElement(type.startsWith('image/') ? 'img' : 'iframe');
      element.src = previewUrl;
      if (element.tagName === 'IFRAME') {
        element.title = file.name;
        element.setAttribute('sandbox', '');
        const link = document.createElement('a');
        link.href = previewUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = 'Open PDF in browser';
        target.append(link);
      } else element.alt = file.name;
      target.append(element);
    }

    function whiteboardPanel() {
      return panel('Whiteboard', `<div class="room-toolbar">
        <label>Pen <select id="room-pen" class="select"><option value="2">Fine pen</option><option value="5">Marker</option><option value="16">Highlighter</option></select></label>
        <label>Ink <select id="room-ink" class="select">${['Black','Blue','Red','Green'].map((name, i) => `<option value="${inkColors[i]}">${name}</option>`).join('')}</select></label>
        ${button('Undo last stroke', 'undo-stroke')}${button('Clear board', 'clear-board')}
      </div><div class="room-board-scroll" tabindex="0"><canvas id="room-board" width="3200" height="2000" aria-label="Drawing canvas"></canvas></div>`);
    }

    function boardDraw(context, stroke) {
      if (!list(stroke?.points).length || !inkColors.includes(stroke.color) || ![2, 5, 16].includes(stroke.size)) return;
      const points = stroke.points.filter(point => Array.isArray(point) && point.every(Number.isFinite));
      if (points.length === 0) return;
      context.strokeStyle = stroke.color;
      context.lineWidth = stroke.size;
      context.globalAlpha = stroke.size === 16 ? 0.28 : 1;
      context.lineCap = 'round';
      context.lineJoin = 'round';
      context.beginPath();
      context.moveTo(...points[0]);
      for (const point of points.slice(1)) context.lineTo(...point);
      if (points.length === 1) context.lineTo(points[0][0] + 0.1, points[0][1]);
      context.stroke();
      context.globalAlpha = 1;
    }

    function setupBoard(canvas, room) {
      const context = canvas.getContext('2d');
      const redraw = strokes => {
        context.clearRect(0, 0, canvas.width, canvas.height);
        for (const stroke of strokes) boardDraw(context, stroke);
      };
      redraw(list(room.strokes));
      let stroke;
      const point = event => {
        const bounds = canvas.getBoundingClientRect();
        return [Math.round(event.clientX - bounds.left), Math.round(event.clientY - bounds.top)];
      };
      canvas.onpointerdown = event => {
        if (!event.isPrimary || event.button !== 0) return;
        canvas.setPointerCapture(event.pointerId);
        stroke = {color: document.querySelector('#room-ink').value, size: Number(document.querySelector('#room-pen').value), points: [point(event)]};
        boardDraw(context, stroke);
      };
      canvas.onpointermove = event => {
        if (!event.isPrimary || !stroke || stroke.points.length >= 2000) return;
        const next = point(event);
        boardDraw(context, {...stroke, points: [stroke.points.at(-1), next]});
        stroke.points.push(next);
      };
      const finish = event => {
        if (!event.isPrimary || !stroke) return;
        if (roomFor(room.key) === room && updateRoom(room, {strokes: [...list(room.strokes), stroke]}, false)) {
          room = roomFor(room.key);
        }
        stroke = null;
        redraw(list(room.strokes));
      };
      canvas.onpointerup = finish;
      canvas.onpointercancel = finish;
    }

    function researchPanel(room) {
      return panel('Research sources', `<div class="room-toolbar">
        <a class="btn btn-small" href="https://notebooklm.google.com/" target="_blank" rel="noopener noreferrer">Open NotebookLM ↗</a>
        ${button('Ask Agent', 'agent')} ${button('Export source list', 'source-export')}
      </div><form class="room-form" data-room-form="source">
        ${field('title', 'Paper, dataset or tool', 'text', 'required maxlength="200"')}${field('url', 'Source URL', 'url', 'required')}
        <button class="btn btn-accent">Save source</button></form>` +
        (list(room.sources).map(source => `<div class="list-task"><a href="${esc(safeUrl(source.url))}" target="_blank" rel="noopener noreferrer">${esc(source.title)}</a>
          ${button('Remove', 'delete-source', source.id)}</div>`).join('') || empty('Save paper, dataset, and research tool links.')));
    }

    let agentEndpoint = '';
    let newsEndpoint = '';
    let researchField = '';
    let newsItems = [];
    let newsStatus = '';

    // Keep drafts and conversations in this tab, scoped to their originating room.
    const threads = new Map();
    const dialog = document.querySelector('#research-agent');
    const composer = dialog.querySelector('form');
    let currentChat;
    let context;
    function showChat(chat) {
      currentChat = chat;
      for (const name of ['recipient','subject','message','prompt']) {
        composer.elements[name].value = chat[name] || '';
      }
      dialog.querySelector('#mail').open = Boolean(chat.subject || chat.message);
      dialog.querySelector('#connection').open = !agentEndpoint;
      dialog.querySelector('[role=status]').replaceChildren();
      const history = dialog.querySelector('#chat-list');
      history.replaceChildren();
      for (const thread of threads.get(context)) {
        const item = document.createElement('button');
        item.textContent = thread.messages[0]?.slice(0,42) || thread.prompt?.slice(0,42) || 'New conversation';
        item.setAttribute('aria-current',String(thread===chat));
        item.onclick = () => showChat(thread);
        history.append(item);
      }
      const transcript = dialog.querySelector('#transcript');
      transcript.replaceChildren();
      chat.messages.forEach((message,index)=>{
        const bubble = document.createElement('p');
        bubble.dir = 'auto';
        bubble.textContent = message;
        bubble.setAttribute('aria-label',index%2 ? 'AI Agent' : 'You');
        transcript.append(bubble);
      });
      const body = dialog.querySelector('.chat-body');
      body.scrollTop = body.scrollHeight;
    }
    function newChat() {
      const chat = {messages:[],recipient:owner(context)?.email || ''};
      threads.get(context).unshift(chat);
      showChat(chat);
    }
    dialog.querySelector('#new-chat').onclick = newChat;
    composer.addEventListener('input',event=>{
      const name = event.target.name;
      if (['recipient','subject','message','prompt'].includes(name)) currentChat[name] = event.target.value;
    });
    function agent() {
      context = host.view() === 'workroom' ? activeKey : '';
      if (!threads.has(context)) threads.set(context,[]);
      const chats = threads.get(context);
      dialog.querySelector('[data-agent-context]').textContent = context ? label(context) : 'General workspace';
      const people = host.view() === 'opportunities' && discoverTab === 'people';
      if (people || !chats.length) newChat();
      else showChat(chats.includes(currentChat) ? currentChat : chats[0]);
      if (people) {
        const query = document.querySelector('[data-room-form="people"] input').value.trim();
        currentChat.prompt = 'Find faculty and lab students matching ' + query + '. Include institution, role, and official profile links.';
        composer.elements.prompt.value = currentChat.prompt;
      }
      dialog.showModal();
    }

    function endpointUrl(value) {
      const url = new URL(value);
      if (!(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname))) ||
          url.username || url.password) throw Error('Enter an HTTPS URL or a localhost URL for local development.');
      return url;
    }

    async function agentRequest(form) {
      const status = form.querySelector('[role=status]');
      const values = new FormData(form);
      const submit = form.querySelector('button[type=submit]');
      const chat = currentChat;
      const key = context;
      submit.disabled = true;
      try {
        if (!values.get('endpoint')) {
          dialog.querySelector('#connection').open = true;
          composer.elements.endpoint.focus();
          throw Error('Enter your agent webhook URL to send a prompt.');
        }
        const url = endpointUrl(values.get('endpoint'));
        agentEndpoint = url.href;
        const text = String(values.get('prompt')).trim();
        if (!text) throw Error('Enter a prompt.');
        status.textContent = 'Waiting for the agent…';
        const response = await fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({prompt: text}), credentials: 'omit', referrerPolicy: 'no-referrer',
          redirect: 'error', signal: AbortSignal.timeout(30000)});
        if (!response.ok) throw Error(`Agent returned HTTP ${response.status}.`);
        const reply = await response.json();
        const output = reply?.reply;
        if (typeof output !== 'string') throw Error('The agent must return JSON with a reply string.');
        chat.messages.push(text,output.slice(0,30000));
        if (chat.prompt === text || chat.prompt?.trim() === text) chat.prompt = '';
        if (typeof reply.draft?.subject === 'string' && typeof reply.draft?.body === 'string') {
          chat.subject = reply.draft.subject;
          chat.message = reply.draft.body;
        }
        if (currentChat !== chat) return;
        showChat(chat);
        const proposal = reply.action;
        if (proposal && ['task','event','contact'].includes(proposal.type) && typeof proposal.title === 'string' && proposal.title.trim()) {
          const title = proposal.title.trim().slice(0,200);
          const date = /^\d{4}-\d{2}-\d{2}$/.test(proposal.date) ? proposal.date : '';
          if (proposal.type !== 'event' || date) {
            const apply = document.createElement('button');
            apply.type = 'button';
            apply.className = 'btn';
            apply.textContent = 'Add ' + proposal.type + ': ' + title + (date ? ' · ' + date : '');

            apply.onclick = () => {
              const state = host.state();
              let fields;
              if (proposal.type === 'task') fields = {tasks:[...state.tasks,{id:uid(),title,due:date,done:false,roomKey:key}]};
              if (proposal.type === 'event') fields = {events:[...events(),{id:uid(),title,date,roomKey:key}]};
              if (proposal.type === 'contact') fields = {contacts:[...state.contacts,{id:uid(),name:title,institution:String(proposal.institution || '').slice(0,200),role:String(proposal.role || '').slice(0,100)}]};
              if (commit(fields)) apply.remove();
            };
            status.append(document.createElement('br'),apply);
          }
        }
      } catch (error) {
        if (currentChat === chat) status.textContent = error.message;
      } finally {
        submit.disabled = false;
      }
    }

    function emailDraft() {
      const dialog = document.querySelector('#research-agent');
      const input = name => dialog.querySelector(`[name=${name}]`);
      const recipient = input('recipient').value.trim();
      const subject = input('subject').value.trim();
      const message = input('message').value.trim();
      if (!recipient || !input('recipient').reportValidity() || !subject || !message) {
        notify('Review the recipient, subject, and message first.');
        return;
      }
      if (!confirm(`Open this draft for ${recipient} in your email app?`)) return;
      const mail = new URL('mailto:' + encodeURIComponent(recipient));
      mail.searchParams.set('subject', subject);
      mail.searchParams.set('body', message);
      window.location.href = mail.href.replace(/\+/g, '%20');
    }

    function discover(standard) {
      const tabs = `<nav class="room-tabs" aria-label="Discover sections">${[['opportunities','Opportunities'], ['people','Faculty & students'], ['news','Research news']].map(([id, name]) =>
        `<button class="btn ${discoverTab === id ? 'btn-accent' : ''}" aria-pressed="${discoverTab === id}" data-room-action="discover" data-room-id="${id}">${name}</button>`).join('')}</nav>`;
      if (discoverTab === 'opportunities') return tabs + standard();
      if (discoverTab === 'people') {
        const query = personQuery.toLowerCase();
        const people = host.state().contacts.filter(person => [person.name, person.role, person.lab, person.institution].join(' ').toLowerCase().includes(query));
        const external = personQuery ?
          `<a class="btn btn-small" href="https://orcid.org/orcid-search/search?searchQuery=${encodeURIComponent(personQuery)}" target="_blank" rel="noopener noreferrer">Search ORCID ↗</a>` : '';
        return tabs + panel('Faculty, students, and labs', `<form class="room-form" data-room-form="people">
          <label class="form-field">Name, lab, university, or role<input class="input" name="query" value="${esc(personQuery)}"></label>
          <button class="btn btn-accent">Find saved people</button>${external}</form>
          <div class="room-toolbar"><button class="btn btn-small" data-action="new-contact">Add contact</button>${button('Search with Agent', 'agent')}</div>` +
          (people.map(person => `<div class="list-task"><div><strong>${esc(person.name)}</strong><div class="text-muted">${esc([person.role, person.lab, person.institution].filter(Boolean).join(' · '))}</div></div>${roomButton('contact', person.id)}</div>`).join('') || empty('No saved people match. Search ORCID or add a contact.')));
      }
      return tabs + panel('Research news', `<form class="room-form" data-room-form="news">
        <label class="form-field">Research field<input class="input" name="field" value="${esc(researchField)}" required></label>
        <label class="form-field">News API URL (optional)<input class="input" name="endpoint" type="url" value="${esc(newsEndpoint)}" placeholder="https://"></label>
        <button class="btn btn-accent">Get latest results</button></form>
        <p class="medium text-muted">By default, results are recent journal articles from Crossref.</p>
        <div class="text-muted" role="status">${esc(newsStatus)}</div>` +
        newsItems.map(item => `<div class="list-task"><div><a href="${esc(safeUrl(item.url))}" target="_blank" rel="noopener noreferrer">${esc(item.title)}</a><div class="tiny text-muted">${esc(item.source)} ${esc(item.date)}</div></div></div>`).join(''));
    }

    async function fetchNews(values) {
      const field = String(values.get('field')).trim();
      const endpoint = String(values.get('endpoint')).trim();
      if (!field) return;
      researchField = field;
      newsEndpoint = endpoint;
      newsItems = [];
      newsStatus = 'Fetching research results…';
      host.render();
      const request = ++newsRequest;
      try {
        const url = endpoint ? endpointUrl(endpoint) : new URL('https://api.crossref.org/works');
        if (endpoint) url.searchParams.set('field', field);
        else {
          const since = new Date();
          since.setUTCDate(since.getUTCDate() - 60);
          url.search = new URLSearchParams({query: field, rows: '12', sort: 'score',
            filter: `type:journal-article,from-pub-date:${since.toISOString().slice(0, 10)}`});
        }
        const response = await fetch(url, {credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: AbortSignal.timeout(15000)});
        if (!response.ok) throw Error(`Research feed returned HTTP ${response.status}.`);
        const payload = await response.json();
        const items = endpoint ? payload.items : list(payload.message?.items).map(item => ({
          title: item.title?.[0], url: item.URL, source: item['container-title']?.[0],
          date: item.published?.['date-parts']?.[0]?.join('-')
        }));
        if (!Array.isArray(items)) throw Error('The feed must return an items array.');
        if (request !== newsRequest) return;
        newsItems = items.filter(item => typeof item?.title === 'string' && safeUrl(item.url) !== '#').slice(0, 40);
        newsStatus = newsItems.length ? '' : 'No results found for this field.';
      } catch (error) {
        if (request !== newsRequest) return;
        newsStatus = error.message;
      }
      if (host.view() === 'opportunities' && discoverTab === 'news') host.render();
    }
    let newsRequest = 0;

    function eventForm() {
      return `<form class="room-form" data-room-form="global-event">${field('title', 'Event title', 'text', 'required maxlength="200"')}${field('date', 'Date', 'date', 'required')}
        <label class="form-field">Workspace<select class="select" name="room"><option value="">General</option>
        ${rooms().filter(room => room && owner(room.key)).map(room => `<option value="${esc(room.key)}">${esc(label(room.key))}</option>`).join('')}</select></label>
        <button class="btn btn-accent">Add event</button></form>`;
    }

    function removeEvent(id, ask = true) {
      if (!ask || confirm('Remove this calendar event?')) commit({events: events().filter(event => event.id !== id)});
    }

    function reset() {
      threads.clear();
      currentChat = null;
      activeKey = '';
      activeNote = '';
      activeFile = '';
      draft = null;
      unlocked = null;
    }

    function leaveNote() {
      const details = currentDraft();
      const note = list(roomFor(activeKey)?.notes).find(item => item.id === activeNote);
      if (details && note && (details.html !== (note.sealed ? unlocked?.html : note.html) ||
          details.title !== note.title || details.theme !== note.theme) &&
          !confirm('Discard unsaved changes to this note?')) return false;
      draft = null;
      unlocked = null;
      return true;
    }

    async function insertImage(file, editor) {
      if (!file) return;
      if (!['image/png','image/jpeg','image/gif','image/webp'].includes(file.type) || file.size > 300000) {
        throw Error('Choose a PNG, JPEG, GIF, or WebP image up to 300 KB.');
      }
      const image = `<img src="data:${file.type};base64,${await readFile(file)}" alt="">`;
      if (!editor?.isConnected) return;
      editor.focus();
      document.execCommand('insertHTML', false, image);
    }

    function format(command) {
      const editor = document.querySelector('#room-editor');
      editor.focus();
      if (command === 'choose-plannet') {
        const base = prompt('Enter your PlanNet website address.');
        if (safeUrl(base) === '#') return;
        const url = new URL(base);
        url.searchParams.set('pickAction', '1');
        window.open(url.href, '_blank', 'noopener,noreferrer');
      } else if (command === 'image') {
        document.querySelector('#room-note-image').click();
      } else if (command === 'table') {
        document.execCommand('insertHTML', false, '<table><tbody><tr><td>Column 1</td><td>Column 2</td></tr><tr><td><br></td><td><br></td></tr></tbody></table><p><br></p>');
      } else if (command === 'link' || command === 'plannet') {
        const value = prompt(command === 'plannet' ? 'Paste the PlanNet action link.' : 'Enter the link URL.');
        const url = safeUrl(value);
        if (url === '#') return;
        const text = window.getSelection().toString() || (command === 'plannet' ? 'PlanNet action' : url);
        document.execCommand('insertHTML', false, `<a href="${esc(url)}">${esc(text)}</a>`);
      } else if (command === 'rtl' || command === 'ltr') {
        document.execCommand('formatBlock', false, 'p');
        const anchor = window.getSelection()?.anchorNode;
        const paragraph = (anchor?.parentElement || editor).closest('p, h1, h2, h3, div');
        if (paragraph && paragraph !== editor && editor.contains(paragraph)) paragraph.dir = command;
        else document.execCommand('insertHTML', false, `<p dir="${command}"><br></p>`);
      } else if (command === 'heading') {
        document.execCommand('formatBlock', false, 'h2');
      } else document.execCommand(command);
    }

    async function handleAction(element) {
      const action = element.dataset.roomAction;
      const id = element.dataset.roomId;
      const room = roomFor(activeKey);
      const note = list(room?.notes).find(item => item.id === activeNote);
      if (action === 'open') {
        if ((activeKey === id || leaveNote())) open(id);
      } else if (action === 'agent') agent();
      else if (action === 'close-agent') document.querySelector('#research-agent').close();
      else if (action === 'email-draft') emailDraft();
      else if (action === 'drive' || action === 'gmail') {
        const dialog = document.querySelector('#research-agent');
        const form = dialog.querySelector('form');
        const value = name => form.elements[name].value.trim();
        element.disabled = true;
        try {
          if (action === 'drive') {
            dialog.close();
            try {
              const doc = await ResearchTrackGoogle.pick(value('googleClient'), value('pickerKey'), value('projectNumber'));
              if (doc && safeUrl(doc.url) !== '#') currentChat.prompt = form.elements.prompt.value += '\n' + doc.name + ' ' + doc.url;
            } finally { dialog.showModal(); }
          } else {
            const to = value('recipient'), subject = value('subject'), body = value('message');
            if (!to || !form.elements.recipient.reportValidity() || !subject || !body) throw Error('Complete the recipient, subject and message.');
            if (!confirm('Send this email via Gmail?\n\nTo: ' + to + '\nSubject: ' + subject + '\n\n' + body)) return;
            await ResearchTrackGoogle.send(value('googleClient'), to, subject, body);
            form.querySelector('[role=status]').textContent = 'Email sent.';
          }
        } catch (error) { form.querySelector('[role=status]').textContent = error.message; }
        finally { element.disabled = false; }
      }
      else if (action === 'discover') {
        discoverTab = id;
        host.render();
      } else if (action === 'delete-event') removeEvent(id);
      else if (!room || !owner(room.key)) return;
      else if (action === 'tab') {
        if (id === activeTab || !leaveNote()) return;
        activeTab = id;
        activeFile = '';
        host.render();
      } else if (action === 'source-export' && room.mode === 'lab') {
        const lines = list(room.sources).map(source => source.title + '\n' + safeUrl(source.url));
        host.download('research-sources.txt', [label(room.key),...lines].join('\n\n'), 'text/plain;charset=utf-8');
      } else if (action === 'upgrade') {
        if (updateRoom(room, {mode: 'lab'})) notify('WorkRoom converted to WorkLab');
      } else if (action === 'new-note') {
        if (!leaveNote()) return;
        const newNote = {id: uid(), title: 'Untitled note', theme: 'white', html: ''};
        if (updateRoom(room, {notes: [...list(room.notes), newNote]}, false)) {
          activeNote = newNote.id;
          host.render();
          document.querySelector('#room-note-title')?.select();
        }
      } else if (action === 'note') {
        if (id === activeNote || !leaveNote()) return;
        activeNote = id;
        host.render();
      } else if (action === 'save-note') await saveNote();
      else if (action === 'lock-note') await saveNote(true);
      else if (action === 'delete-note' && note && confirm('Delete this note?')) {
        if (updateRoom(room, {notes: list(room.notes).filter(item => item !== note)}, false)) {
          draft = null;
          unlocked = null;
          activeNote = '';
          host.render();
        }
      } else if (action === 'format') format(id);
      else if (action === 'preview') {
        activeFile = id;
        host.render();
      } else if (action === 'download') {
        const file = list(room.files).find(item => item.id === id);
        if (file && fileData(file)) host.download(file.name, decode(file.data), 'application/octet-stream');
      } else if (action === 'delete-file' && confirm('Remove this attachment?')) {
        if (activeFile === id) activeFile = '';
        updateRoom(room, {files: list(room.files).filter(file => file.id !== id)});
      } else if (action === 'undo-stroke') updateRoom(room, {strokes: list(room.strokes).slice(0, -1)});
      else if (action === 'clear-board' && confirm('Clear the whiteboard?')) updateRoom(room, {strokes: []});
      else if (action === 'delete-source' && confirm('Remove this research source?')) {
        updateRoom(room, {sources: list(room.sources).filter(source => source.id !== id)});
      }
    }

    async function handleForm(form) {
      const values = new FormData(form);
      const action = form.dataset.roomForm;
      if (action === 'agent') return agentRequest(form);
      if (action === 'news') return fetchNews(values);
      if (action === 'people') {
        personQuery = String(values.get('query')).trim();
        host.render();
        return;
      }
      const room = roomFor(activeKey);
      if (action === 'event' || action === 'global-event') {
        if (action === 'event' && !owner(room?.key)) return;
        const title = String(values.get('title')).trim();
        const date = String(values.get('date'));
        const key = action === 'event' ? room.key : String(values.get('room') || '');
        if (title && /^\d{4}-\d{2}-\d{2}$/.test(date) && (!key || owner(key))) {
          commit({events: [...events(), {id: uid(), roomKey: key, title, date}]});
        }
        return;
      }
      if (!room || !owner(room.key)) return;
      if (action === 'edit-file' || action === 'new-file') {
        const editing = action === 'edit-file';
        const previous = list(room.files).find(item => item.id === form.dataset.file);
        if (editing && (!previous || fileType(previous.name) !== 'text/plain')) return;
        const filename = editing ? previous.name : String(values.get('filename')).trim();
        if (!filename) throw Error('Enter a filename.');
        const bytes = encoder.encode(String(values.get('contents') || ''));
        if (bytes.length > 1000000) throw Error('Maximum file size is 1 MB.');
        const item = {id: previous?.id || uid(), name: editing || fileType(filename) === 'text/plain' ? filename : filename + '.txt', data: encode(bytes)};
        activeFile = item.id;
        updateRoom(room, {files: editing ? room.files.map(f => f.id === item.id ? item : f) : [...list(room.files),item]});
      } else if (action === 'unlock') {
        const note = list(room.notes).find(item => item.id === activeNote);
        if (!note?.sealed || !globalThis.crypto?.subtle) throw Error('Open ResearchTrack over HTTPS or localhost to unlock notes.');
        const {salt, iv, data} = note.sealed;
        try {
          const key = await noteKey(String(values.get('passphrase')), decode(salt));
          const plain = await crypto.subtle.decrypt({name: 'AES-GCM', iv: decode(iv)}, key, decode(data));
          if (activeNote !== note.id || roomFor(activeKey) !== room || host.view() !== 'workroom' || activeTab !== 'notes') return;
          unlocked = {id: note.id, key, html: new TextDecoder().decode(plain)};
        } catch {
          throw Error('This passphrase could not unlock the note.');
        }
        host.render();
      } else if (action === 'task') {
        const title = String(values.get('title')).trim();
        if (title) commit({tasks: [...host.state().tasks, {id: uid(), roomKey: room.key, title, due: values.get('due'), done: false}]});
      } else if (action === 'source') {
        const title = String(values.get('title')).trim();
        const url = safeUrl(values.get('url'));
        if (!title || url === '#') throw Error('Enter a title and an HTTP or HTTPS URL.');
        updateRoom(room, {sources: [...list(room.sources), {id: uid(), title, url}]});
      }
    }

    async function handleFile(input) {
      const file = input.files?.[0];
      if (!file) return;
      if (input.id === 'room-note-image') {
        await insertImage(file, document.querySelector('#room-editor'));
        input.value = '';
        return;
      }
      const room = roomFor(activeKey);
      if (!fileType(file.name) || file.size > 1000000 || file.size === 0) {
        input.value = '';
        throw Error('Choose a supported attachment between 1 byte and 1 MB.');
      }
      const data = await readFile(file);
      if (!room || roomFor(activeKey) !== room) return;
      if (updateRoom(room, {files: [...list(room.files), {id: uid(), name: file.name, data}]})) notify('File attached');
      else input.value = '';
    }

    function afterRender() {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = '';
      const room = roomFor(activeKey);
      const canvas = document.querySelector('#room-board');
      if (canvas && room) setupBoard(canvas, room);
      const target = document.querySelector('#room-file-preview');
      const file = list(room?.files).find(item => item.id === activeFile);
      if (target && fileData(file)) preview(file, target).catch(error => {target.textContent = error.message;});
      const editor = document.querySelector('#room-editor');
      if (editor) editor.onpaste = event => {
        event.preventDefault();
        const image = Array.from(event.clipboardData.files).find(file => file.type.startsWith('image/'));
        if (image) insertImage(image, editor).catch(error => notify(error.message));
        else document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
      };
    }

    document.addEventListener('mousedown', event => {
      if (event.target.closest('[data-room-action="format"]')) event.preventDefault();
    });
    document.addEventListener('click', event => {
      const button = event.target.closest('[data-room-action]');
      if (button) handleAction(button).catch(error => notify(error.message));
    });
    document.addEventListener('submit', event => {
      if (!event.target.matches('[data-room-form]')) return;
      event.preventDefault();
      handleForm(event.target).catch(error => notify(error.message));
    });
    document.addEventListener('change', event => {
      if (['room-note-image', 'room-attachment'].includes(event.target.id)) handleFile(event.target).catch(error => notify(error.message));
      if (event.target.id === 'room-text-color') {
        document.querySelector('#room-editor')?.focus();
        document.execCommand('foreColor', false, event.target.value);
      }
    });
    document.addEventListener('input', event => {
      if (['room-note-title', 'room-editor'].includes(event.target.id)) currentDraft();
    });
    document.addEventListener('change', event => {
      if (event.target.id !== 'room-note-theme') return;
      const details = currentDraft();
      const editor = document.querySelector('#room-editor');
      editor.className = 'room-editor room-paper-' + details.theme;
    });
    document.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && document.querySelector('#room-editor')) {
        event.preventDefault();
        saveNote().catch(error => notify(error.message));
      }
    });

    return {roomButton, renderRoom, roomList, discover, events, eventForm, removeEvent, label, leaveNote, reset, afterRender};
  }

  window.ResearchTrackWorkrooms = {create};
})();
