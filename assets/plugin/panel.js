(function () {
    'use strict';

    var S = window.StatsEnhancer;
    var panel = document.getElementById('se-panel');
    if (!S || !panel) {
        return;
    }

    var runBtn = document.getElementById('se-run');
    var statusEl = document.getElementById('se-status');
    var resultsEl = document.getElementById('se-results');
    var state = { job: S.jobId || '', result: null, polling: false, startedAt: 0, task: false, tab: 'all', reused: false };
    var freshBtn = null;
    var runsEl = null;
    var runsKey = 'se-runs-' + S.postId;
    var used = {};
    (S.used || []).forEach(function (u) {
        if (u && u.job_id && u.addon_id) {
            used[u.job_id + ':' + u.addon_id] = true;
        }
    });

    var STAGES = {
        queued: 'Queued',
        start: 'Starting',
        plan: 'Reading the story',
        fetch: 'Pulling the stats',
        design: 'Building the graphics, widgets and suggestions',
        render: 'Drawing the graphics',
        finished: 'Finishing up'
    };

    var TEMPLATE_LABELS = {
        stat_widget: 'Key stat',
        versus_widget: 'Head to head',
        form_widget: 'Recent form',
        status_widget: 'Status',
        bar_series: 'Game-by-game chart',
        split_card: 'Split card',
        compare_bars: 'Comparison chart',
        leaderboard: 'Leaderboard',
        key_numbers: 'By the numbers',
        context_card: 'Status card',
        table: 'Table',
        timeline: 'Timeline',
        voices: 'Who said what',
        statline: 'Stat line',
        claim_card: 'Claim check',
        turning_point: 'Turning point',
        history_strip: 'History chart',
        season_bars: 'Season by season'
    };

    var FEED_LABELS = {
        player_gamelogs: 'player game logs',
        team_gamelogs: 'team game logs',
        team_games: 'schedule and results',
        player_totals: 'player season totals',
        league_player_totals: 'league player totals',
        league_team_totals: 'league team totals',
        standings: 'standings',
        injuries: 'injury report',
        team_history: 'team history (every game)',
        player_history: 'player history (every game)'
    };

    function h(tag, attrs, children) {
        var el = document.createElement(tag);
        Object.keys(attrs || {}).forEach(function (k) {
            var v = attrs[k];
            if (v === null || v === undefined || v === false) {
                return;
            }
            if (k === 'class') {
                el.className = v;
            } else if (k === 'text') {
                el.textContent = v;
            } else if (k.indexOf('on') === 0 && typeof v === 'function') {
                el.addEventListener(k.slice(2), v);
            } else {
                el.setAttribute(k, v === true ? '' : v);
            }
        });
        (children || []).forEach(function (c) {
            if (c === null || c === undefined || c === false) {
                return;
            }
            el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
        });
        return el;
    }

    function esc(s) {
        return String(s === undefined || s === null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function norm(s) {
        return String(s || '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
            .replace(/\s+/g, ' ').trim().toLowerCase();
    }

    var RETRYABLE = { status: true, task: true, play: true, render: true, revise: true, more: true, play_make: true };
    var KEYED = { revise: true, more: true, play_make: true };
    var RETRY_WAITS = [1000, 2500, 5000];

    function pause(ms) {
        return new Promise(function (resolve) { window.setTimeout(resolve, ms); });
    }

    function request(action, data) {
        var fields = Object.assign({}, data || {});
        if (KEYED[action] && !fields.client_key) {
            fields.client_key = 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
        }
        var attempt = 0;
        var again = function (err) {
            if (RETRYABLE[action] && attempt < RETRY_WAITS.length) {
                return pause(RETRY_WAITS[attempt++]).then(send);
            }
            throw err;
        };
        var send = function () {
            var fd = new FormData();
            fd.append('action', 'stats_enhancer_' + action);
            fd.append('nonce', S.nonce);
            fd.append('post_id', S.postId);
            Object.keys(fields).forEach(function (k) {
                fd.append(k, fields[k]);
            });
            return fetch(S.ajaxUrl, { method: 'POST', body: fd, credentials: 'same-origin' })
                .then(function (r) {
                    if (r.status === 502 || r.status === 503 || r.status === 504) {
                        return again(new Error('The server is busy (HTTP ' + r.status + '). Try again in a minute.'));
                    }
                    return r.json().catch(function () {
                        throw new Error('The server returned an unreadable response (HTTP ' + r.status + ').');
                    });
                }, function () {
                    return again(new Error('Couldn\u2019t reach the server. Check your connection and try again.'));
                });
        };
        return send().then(function (j) {
            if (!j || !j.success) {
                throw new Error((j && j.data && j.data.message) || 'Request failed.');
            }
            return j.data;
        });
    }

    function storageGet(key) {
        try {
            return JSON.parse(window.localStorage.getItem(key) || 'null');
        } catch (e) {
            return null;
        }
    }

    function storageSet(key, value) {
        try {
            window.localStorage.setItem(key, JSON.stringify(value));
        } catch (e) {
            return;
        }
    }

    function dismissed() {
        return storageGet('se-dismissed-' + state.job) || [];
    }

    function hasBlockEditor() {
        return !!(S.blockEditor && window.wp && wp.data && wp.blocks && wp.data.select('core/block-editor'));
    }

    function editorData() {
        if (hasBlockEditor()) {
            var ed = wp.data.select('core/editor');
            return {
                title: ed.getEditedPostAttribute('title') || '',
                content: ed.getEditedPostContent() || '',
                categories: (ed.getEditedPostAttribute('categories') || []).join(','),
                tags: (ed.getEditedPostAttribute('tags') || []).join(','),
                photo: ed.getEditedPostAttribute('featured_media') || ''
            };
        }
        var title = (document.getElementById('title') || {}).value || '';
        var content = '';
        if (window.tinymce && tinymce.get('content') && !tinymce.get('content').isHidden()) {
            content = tinymce.get('content').getContent();
        } else {
            content = (document.getElementById('content') || {}).value || '';
        }
        var cats = Array.prototype.map.call(
            document.querySelectorAll('#categorychecklist input[type=checkbox]:checked'),
            function (i) { return i.value; }
        );
        return { title: title, content: content, categories: cats.join(','), tags: '' };
    }

    function setStatus(text, kind) {
        statusEl.hidden = !text;
        statusEl.className = 'se-status' + (kind ? ' se-status-' + kind : '');
        statusEl.textContent = text || '';
    }

    function setBusy(busy) {
        runBtn.disabled = busy || panel.getAttribute('data-configured') !== '1';
        runBtn.textContent = busy ? 'Working…' : (state.result ? 'Run again with this brief' : 'Make graphics');
        if (freshBtn) {
            freshBtn.disabled = runBtn.disabled;
        }
        if (skipBtn) {
            skipBtn.disabled = runBtn.disabled;
            skipBtn.hidden = !!state.job;
        }
        renderRuns();
    }

    function runList() {
        var list = (storageGet(runsKey) || []).filter(function (id) { return typeof id === 'string' && id; });
        return list.sort().reverse();
    }

    function addRun(id) {
        if (!id) {
            return;
        }
        var list = runList();
        if (list.indexOf(id) < 0) {
            list.push(id);
        }
        storageSet(runsKey, list.sort().reverse().slice(0, 12));
    }

    function runTime(id) {
        var m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/.exec(id || '');
        if (!m) {
            return id;
        }
        var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
        return d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    }

    function renderRuns() {
        if (!runsEl || !freshBtn) {
            return;
        }
        freshBtn.hidden = !state.job;
        var list = runList();
        runsEl.innerHTML = '';
        runsEl.hidden = !state.job || list.length < 2;
        if (runsEl.hidden) {
            return;
        }
        var sel = h('select', { class: 'se-input se-runs-select', 'aria-label': 'Run to show' }, list.map(function (id, i) {
            return h('option', { value: id, selected: id === state.job, text: runTime(id) + (i === 0 ? ' (latest)' : '') });
        }));
        sel.disabled = state.polling;
        sel.addEventListener('change', function () { showRun(sel.value); });
        runsEl.appendChild(h('label', { class: 'se-runs-label' }, [h('span', { text: 'Showing the run from' }), sel]));
        runsEl.appendChild(h('span', { text: list.length + ' runs of this article. Switch between them to compare; Run fresh adds a new one made by the latest version of the tool.' }));
    }

    function showRun(id) {
        if (!id || id === state.job || state.polling) {
            return;
        }
        state.job = id;
        state.result = null;
        state.startedAt = 0;
        state.reused = false;
        resultsEl.innerHTML = '';
        poll();
    }

    function start(fresh, skip) {
        var data = editorData();
        if (!String(data.content).replace(/<[^>]*>/g, '').trim()) {
            setStatus('Write the article first: the tool needs the text to work from.', 'error');
            return;
        }
        setBusy(true);
        setStatus('Sending the article…');
        request('start', {
            title: data.title,
            content: data.content,
            categories: data.categories,
            tags: data.tags,
            focus: focusEl && !skip ? focusEl.value.trim() : '',
            photo_id: data.photo || '',
            fresh: fresh ? '1' : ''
        }).then(function (r) {
            state.job = r.job_id;
            state.startedAt = Date.now();
            state.reused = !!r.reused;
            addRun(r.job_id);
            poll();
        }).catch(function (e) {
            setBusy(false);
            setStatus(e.message, 'error');
        });
    }

    function poll() {
        if (!state.job) {
            return;
        }
        state.polling = true;
        setBusy(true);
        request('status', { job_id: state.job }).then(function (r) {
            if (r.status === 'queued' || r.status === 'running') {
                var secs = state.startedAt ? Math.round((Date.now() - state.startedAt) / 1000) : 0;
                setStatus((STAGES[r.stage] || 'Working') + '…' + (secs ? ' (' + secs + 's)' : ''));
                if (state.startedAt && Date.now() - state.startedAt > 9 * 60 * 1000) {
                    state.polling = false;
                    setBusy(false);
                    setStatus('This is taking much longer than usual. Try again in a minute.', 'error');
                    return;
                }
                window.setTimeout(poll, 2500);
                return;
            }
            state.polling = false;
            state.result = r;
            setBusy(false);
            render();
            if (state.reused && r.status === 'done') {
                setStatus('This is the saved result from ' + runTime(state.job) + ': the article hasn’t changed since that run. Use Run fresh for a new run made by the latest version of the tool.', 'info');
            }
            state.reused = false;
        }).catch(function (e) {
            state.polling = false;
            setBusy(false);
            setStatus(e.message, 'error');
        });
    }

    var SECTIONS = {
        fix: { title: 'Figures to fix', hint: 'Numbers in your draft that the data disagrees with' },
        writing: { title: 'Writing suggestions', hint: 'Facts that size the story’s moments, ready to drop into the text' },
        graphic: { title: 'Graphics', hint: 'Full-size infographics that tell the story' },
        play: { title: 'Interactive widgets', hint: 'Readers tap through or explore these inside the article' },
        widget: { title: 'Stat strips', hint: 'Small stat strips that sit right after one sentence' },
        table: { title: 'Tables', hint: 'Rows for readers who want the detail, as a table or as a graphic' },
        source: { title: 'Make it from your article', hint: 'Its own numbers, or the paragraphs you pick' }
    };

    var TYPE_NAMES = {
        graphic: ['graphic', 'graphics'],
        widget: ['stat strip', 'stat strips'],
        play: ['interactive widget', 'interactive widgets'],
        table: ['table', 'tables'],
        writing: ['writing suggestion', 'writing suggestions'],
        fix: ['figure to fix', 'figures to fix']
    };

    function typeOf(a) {
        if (a.kind === 'table') {
            return 'table';
        }
        return a.size === 'widget' ? 'widget' : 'graphic';
    }

    function plural(key, n) {
        return n + ' ' + TYPE_NAMES[key][n === 1 ? 0 : 1];
    }

    function openState() {
        return storageGet('se-open') || {};
    }

    function section(key, count, sub, children) {
        var meta = SECTIONS[key];
        var saved = openState();
        var el = h('details', { class: 'se-section se-section-' + key, id: 'se-section-' + key, open: saved[key] === false ? null : true }, [
            h('summary', { class: 'se-section-head' }, [
                h('span', { class: 'se-section-name', text: meta.title }),
                h('span', { class: 'se-count', text: String(count) }),
                h('span', { class: 'se-section-sub', text: sub || meta.hint })
            ]),
            h('div', { class: 'se-section-body' }, children)
        ]);
        el.addEventListener('toggle', function () {
            var o = openState();
            o[key] = el.open;
            storageSet('se-open', o);
        });
        return el;
    }

    function liveAddons(r) {
        var gone = dismissed();
        return (r.addons || []).filter(function (a) { return !a.replaced_by && gone.indexOf(a.id) < 0; });
    }

    function render() {
        var r = state.result;
        resultsEl.innerHTML = '';
        if (!r) {
            return;
        }
        if (r.status === 'failed') {
            setStatus(r.error || 'Something went wrong.', 'error');
            return;
        }
        if (r.status === 'no_data') {
            setStatus(r.error || 'No stat add-ons for this article.', 'info');
            return;
        }
        setStatus('');
        var gone = dismissed();
        var live = liveAddons(r);
        resultsEl.appendChild(summary(r, live));
        if (r.note) {
            resultsEl.appendChild(noteLine(r.note));
        }
        var checks = checksSection(r.checks || []);
        if (checks) {
            resultsEl.appendChild(checks);
        }
        var sugg = suggestionsSection(r.suggestions || []);
        if (sugg) {
            resultsEl.appendChild(sugg);
        }
        var plays = playSection(r);
        if (plays) {
            resultsEl.appendChild(plays);
        }
        ['graphic', 'widget', 'table'].forEach(function (key) {
            var items = live.filter(function (a) { return typeOf(a) === key; });
            if (!items.length) {
                return;
            }
            var main = items.filter(function (a) { return a.tier === 'suggested'; });
            var extra = items.filter(function (a) { return a.tier !== 'suggested'; });
            var kids = [];
            if (main.length) {
                kids.push(h('div', { class: 'se-cards' }, main.map(card)));
            }
            if (extra.length) {
                kids.push(h('details', { class: 'se-more', open: main.length ? null : true }, [
                    h('summary', { text: 'Also possible (' + extra.length + '): these sit close to another add-on' }),
                    h('div', { class: 'se-cards' }, extra.map(card))
                ]));
            }
            resultsEl.appendChild(section(key, items.length, null, kids));
        });
        if (!live.length) {
            resultsEl.appendChild(h('p', { class: 'se-empty', text: r.skipped_reason || 'No graphics were good enough to suggest for this draft. Ask for one below.' }));
        }
        var parts = sourceSection(r);
        if (parts) {
            resultsEl.appendChild(parts);
        }
        resultsEl.appendChild(askBox());
        showTab(state.tab || 'all');
        if (gone.length) {
            resultsEl.appendChild(h('button', {
                type: 'button', class: 'se-link', text: 'Show dismissed (' + gone.length + ')',
                onclick: function () { storageSet('se-dismissed-' + state.job, []); render(); }
            }));
        }
        resultsEl.appendChild(h('p', { class: 'se-foot' }, [
            'Timelines, quotes and stat lines use only what the article says. Statistics come from the ES stats service (MySportsFeeds, nflverse, Retrosheet) and are computed by code, not written by AI.'
        ]));
    }

    var PLAY_FORMATS = [
        ['story', 'Slideshow'], ['ask', 'Questions and answers'], ['sides', 'Both sides'], ['call', 'Your call'], ['guess', 'Take a guess'],
        ['compare', 'Side by side'], ['chart', 'Interactive chart'], ['rank', 'Where they rank'], ['pace', 'What it takes']
    ];
    var PLAY_HELP = {
        story: 'Readers tap through what happened, step by step.',
        ask: 'Readers open a question and the person’s own words answer.',
        sides: 'Readers pick a topic and see what each side says about it.',
        call: 'Readers make the call themselves, then see the ruling and who agrees.',
        guess: 'Readers guess a number, then see the real one.',
        compare: 'Readers see two players, teams or seasons side by side.',
        chart: 'Readers run a finger along the games or seasons.',
        rank: 'Readers see the whole league and find their own team or player.',
        pace: 'Readers move a slider to see what it takes to get there.'
    };
    var PLAY_PICKS = {
        story: ['Fewer slides', 'Start earlier', 'Add the quote from …', 'Leave out …'],
        ask: ['Ask about …', 'Fewer questions', 'Leave out …'],
        sides: ['Add a topic: …', 'Leave out …'],
        call: ['Reword the question', 'Add …’s view', 'Leave out …'],
        guess: ['Use another number', 'Only one number', 'Add a reference number'],
        compare: ['Use other stats', 'Compare with … instead', 'Hide the names'],
        chart: ['Use another stat', 'Show season by season', 'Let readers draw it'],
        rank: ['Use another stat', 'Only the same position'],
        pace: ['Use another mark: …']
    };
    var playPages = {};

    function livePlays(r) {
        var gone = dismissed();
        return (r.interactives || []).filter(function (w) { return gone.indexOf(w.id) < 0; });
    }

    function playPage(w) {
        var key = state.job + ':' + w.id + ':' + (w.version || 1);
        if (!playPages[key]) {
            playPages[key] = request('play', { job_id: state.job, addon_id: w.id }).catch(function (e) {
                delete playPages[key];
                throw e;
            });
        }
        return playPages[key];
    }

    function playPreview(w) {
        var frame = h('iframe', { class: 'se-play-frame', title: w.label + ': ' + w.hook, sandbox: 'allow-scripts', allow: 'fullscreen' });
        frame.style.height = playHeight(w) + 'px';
        var box = h('div', { class: 'se-play' }, [frame]);
        var load = function () {
            playPage(w).then(function (p) {
                frame.srcdoc = p.html;
            }).catch(function (e) {
                box.replaceChildren(h('p', { class: 'se-msg', text: e.message }));
            });
        };
        if (window.IntersectionObserver) {
            var io = new IntersectionObserver(function (es) {
                if (es.some(function (e) { return e.isIntersecting; })) {
                    io.disconnect();
                    load();
                }
            }, { rootMargin: '200px' });
            io.observe(box);
        } else {
            load();
        }
        return box;
    }

    function playHeight(w) {
        return Math.max(340, Math.min(760, parseInt(w.height, 10) || 520));
    }

    function playEmbed(w) {
        if (!S.playUrl) {
            return '';
        }
        var src = S.playUrl + (S.playUrl.indexOf('?') < 0 ? '?' : '&') + 'job=' + encodeURIComponent(state.job) + '&id=' + encodeURIComponent(w.id)
            + (w.version > 1 ? '&v=' + w.version : '');
        var high = playHeight(w);
        return '<iframe src="' + esc(src) + '" title="' + esc(w.label + ': ' + w.hook) + '" width="100%" height="' + high + '" loading="lazy"'
            + ' allow="fullscreen" allowfullscreen style="display:block;width:100%;height:' + high + 'px;border:0"></iframe>';
    }

    function insertPlay(w, mode, btn, msg) {
        var code = playEmbed(w);
        if (!code) {
            showMsg(msg, 'Interactive widgets can’t be inserted here yet: the address they are served from isn’t set in the plugin’s settings.', 'warn');
            return;
        }
        if (hasBlockEditor()) {
            insertBlockAt(wp.blocks.createBlock('core/html', { content: code }), mode, w);
        } else {
            classicInsert(code);
        }
        request('log_insert', { job_id: state.job, addon_id: w.id, template: 'play:' + w.format }).catch(function () { return null; });
        markUsed(w, btn, msg, 'Widget inserted.');
    }

    function playUndo(w, btn, msg) {
        if (taskBusy(msg)) {
            return;
        }
        btn.disabled = true;
        request('play_undo', { job_id: state.job, addon_id: w.id }).then(function (r) {
            state.result = r.result;
            render();
            showCardMsg(w.id, 'Back to the earlier version.', 'ok');
        }).catch(function (e) {
            btn.disabled = false;
            showMsg(msg, e.message, 'error');
        });
    }

    var SOURCES = [['', 'Article and our stats'], ['stats', 'Only our stats (research)'], ['article', 'Only my article']];

    function sourcePick() {
        var value = '';
        var buttons = SOURCES.map(function (x) {
            return h('button', {
                type: 'button', class: 'se-chip' + (x[0] ? '' : ' se-chip-on'), text: x[1], 'aria-pressed': String(!x[0]),
                onclick: function (ev) {
                    value = x[0];
                    buttons.forEach(function (b) {
                        b.classList.toggle('se-chip-on', b === ev.target);
                        b.setAttribute('aria-pressed', String(b === ev.target));
                    });
                }
            });
        });
        return {
            el: h('div', { class: 'se-from', role: 'group', 'aria-label': 'Where the facts come from' }, [
                h('span', { class: 'se-from-label', text: 'Take the facts from' }),
                h('div', { class: 'se-chips' }, buttons)
            ]),
            get: function () { return value; }
        };
    }

    function coverage() {
        var r = state.result || {};
        if (!(r.covers || []).length) {
            return null;
        }
        return h('details', { class: 'se-more se-covers' }, [
            h('summary', { text: 'What can our stats show?' }),
            h('ul', { class: 'se-notes' }, r.covers.map(function (t) { return h('li', { text: t }); })),
            h('p', { class: 'se-ask-sub', text: 'Anything else (contracts, fines, quotes, injuries from past seasons): list the facts in your request and they are drawn as yours.' })
        ]);
    }

    function showOffers(msg, offers, ta) {
        var old = msg.parentNode && msg.parentNode.querySelector('.se-offers');
        if (old) {
            old.parentNode.removeChild(old);
        }
        if (!(offers || []).length || !msg.parentNode) {
            return;
        }
        msg.parentNode.insertBefore(h('div', { class: 'se-offers' }, [
            h('span', { class: 'se-from-label', text: 'Our stats can draw' }),
            h('div', { class: 'se-chips' }, offers.map(function (o) {
                return h('button', { type: 'button', class: 'se-chip', text: o, onclick: function () { ta.value = o; ta.focus(); } });
            }))
        ]), msg.nextSibling);
    }

    function lineRow(x) {
        var msg = h('p', { class: 'se-msg', hidden: true });
        var gone = x.used_by && dismissed().indexOf(x.used_by) >= 0;
        var shown = x.used_by && !gone;
        var btn = shown ? h('button', {
            type: 'button', class: 'se-link', text: 'Already in a graphic: show it',
            onclick: function () { showCardMsg(x.used_by, 'These numbers are here.', 'ok'); }
        }) : h('button', {
            type: 'button', class: 'se-btn', text: 'Make a stat line',
            onclick: function () {
                if (taskBusy(msg)) {
                    return;
                }
                btn.disabled = true;
                showMsg(msg, 'Drawing it…');
                request('line', { job_id: state.job, addon_id: x.id }).then(function (r) {
                    state.result = r.result;
                    render();
                    showCardMsg((r.addon_ids || [])[0], 'Here are those numbers.', 'ok');
                }).catch(function (e) {
                    btn.disabled = false;
                    showMsg(msg, e.message, 'error');
                });
            }
        });
        return h('div', { class: 'se-line' }, [
            h('div', { class: 'se-line-text' }, [
                h('p', { class: 'se-line-who', text: x.title && x.title.toLowerCase().indexOf(x.who.split(' ').pop().toLowerCase()) >= 0 ? x.title : x.who + (x.title ? ': ' + x.title : '') }),
                h('p', { class: 'se-ask-sub', text: x.items.map(function (i) { return i.value + ' ' + i.label; }).join(', ') }),
                msg
            ]),
            btn
        ]);
    }

    function paragraphPicker(r) {
        var msg = h('p', { class: 'se-msg', hidden: true });
        var picked = {};
        var count = h('span', { class: 'se-ask-sub', text: '' });
        var ta = h('textarea', { rows: '2', class: 'se-input', maxlength: '1200', placeholder: 'Optional: how should it look, or what should it show? e.g. “compare the three seasons”' });
        var refresh = function () {
            var n = Object.keys(picked).length;
            btn.disabled = !n;
            count.textContent = n ? n + (n === 1 ? ' paragraph picked' : ' paragraphs picked') : 'Pick up to 8 paragraphs.';
        };
        var rows = r.paragraphs.map(function (p) {
            var box = h('input', { type: 'checkbox', id: 'se-para-' + p.i });
            box.addEventListener('change', function () {
                if (box.checked && Object.keys(picked).length >= 8) {
                    box.checked = false;
                    return;
                }
                if (box.checked) {
                    picked[p.i] = true;
                } else {
                    delete picked[p.i];
                }
                refresh();
            });
            var tags = (p.numbers >= 2 ? [p.numbers + ' numbers'] : []).concat(p.quote ? ['quote'] : []);
            return h('label', { class: 'se-para', for: 'se-para-' + p.i }, [
                box,
                h('span', {}, [p.text + (p.text.length >= 220 ? '…' : ''), tags.length ? h('span', { class: 'se-para-tags', text: tags.join(', ') }) : null])
            ]);
        });
        var btn = h('button', {
            type: 'button', class: 'se-btn se-btn-primary', text: 'Make a graphic from these',
            onclick: function () {
                var ids = Object.keys(picked).map(Number);
                runTask('more', { request: ta.value.trim(), blocks: JSON.stringify(ids) }, btn, msg, function (made) {
                    if (made.length) {
                        showCardMsg(made[0], 'Made from the paragraphs you picked.', 'ok');
                    }
                }, ta);
            }
        });
        refresh();
        return h('details', { class: 'se-more se-pick' }, [
            h('summary', { text: 'Pick paragraphs' }),
            h('p', { class: 'se-ask-sub', text: 'Tick the paragraphs a graphic should be made from.' }),
            h('div', { class: 'se-paras' }, rows),
            ta,
            h('div', { class: 'se-actions' }, [btn, count]),
            msg
        ]);
    }

    function sourceSection(r) {
        var lines = (r.lines || []).filter(function (x) { return (x.items || []).length; });
        if (!lines.length && !(r.paragraphs || []).length) {
            return null;
        }
        var kids = [];
        if (lines.length) {
            kids.push(h('p', { class: 'se-ask-title', text: 'Numbers in your article' }));
            kids.push(h('div', { class: 'se-lines' }, lines.map(lineRow)));
        }
        if ((r.paragraphs || []).length) {
            kids.push(paragraphPicker(r));
        }
        return section('source', lines.length, null, kids);
    }

    function playChange(w) {
        var msg = h('p', { class: 'se-msg', hidden: true });
        var ta = h('textarea', { rows: '2', class: 'se-input', maxlength: '1200', placeholder: 'What should change? e.g. “Ask about the trade instead”' });
        var btn = h('button', {
            type: 'button', class: 'se-btn', text: 'Change it',
            onclick: function () {
                var text = ta.value.trim();
                if (!text) {
                    showMsg(msg, 'Say what should change first.', 'warn');
                    return;
                }
                runTask('play_make', { addon_id: w.id, request: text }, btn, msg, function (ids, t) {
                    if (ids.length) {
                        showCardMsg(ids[0], t && t.note ? 'Changed. ' + t.note : 'Changed.', 'ok');
                    }
                }, ta);
            }
        });
        return h('details', { class: 'se-change' }, [
            h('summary', { text: 'Change this' }),
            h('div', { class: 'se-chips' }, (PLAY_PICKS[w.format] || []).map(function (p) {
                return h('button', { type: 'button', class: 'se-chip', text: p, onclick: function () { ta.value = starter(p); ta.focus(); } });
            })),
            ta,
            h('div', { class: 'se-actions' }, [btn]),
            msg
        ]);
    }

    function playCard(w) {
        var inserted = !!used[state.job + ':' + w.id];
        var msg = h('p', { class: 'se-msg', hidden: true, 'data-role': 'card-msg' });
        var where = w.placement || {};
        return h('div', { class: 'se-card se-card-play' + (inserted ? ' se-card-used' : ''), 'data-addon': w.id }, [
            h('div', { class: 'se-card-head' }, [
                h('span', { class: 'se-type-label', text: w.label, title: PLAY_HELP[w.format] || '' }),
                where.anchor ? h('button', {
                    type: 'button', class: 'se-where', title: 'Show this spot in the article',
                    onclick: function () { jumpTo(where.anchor, where.after_block); }
                }, ['Goes after: “' + where.anchor.slice(0, 70) + (where.anchor.length > 70 ? '…' : '') + '”']) : null
            ]),
            w.changed ? h('p', { class: 'se-badge se-badge-request' }, ['Changed. ', h('button', {
                type: 'button', class: 'se-link', text: 'Undo', onclick: function (ev) { playUndo(w, ev.target, msg); }
            })]) : null,
            playPreview(w),
            h('p', { class: 'se-why', text: w.why || PLAY_HELP[w.format] || '' }),
            h('div', { class: 'se-actions' }, [
                h('button', {
                    type: 'button', class: 'se-btn se-btn-primary', text: inserted ? 'Inserted ✓ Insert again' : 'Insert at suggested spot',
                    onclick: function (ev) { insertPlay(w, 'suggested', ev.target, msg); }
                }),
                hasBlockEditor() ? h('button', {
                    type: 'button', class: 'se-btn', text: 'Insert after selected block',
                    onclick: function (ev) { insertPlay(w, 'selected', ev.target, msg); }
                }) : null,
                h('button', {
                    type: 'button', class: 'se-link', text: 'Dismiss',
                    onclick: function () {
                        var d = dismissed();
                        d.push(w.id);
                        storageSet('se-dismissed-' + state.job, d);
                        render();
                    }
                })
            ]),
            playChange(w),
            msg
        ]);
    }

    function playAsk(r) {
        var msg = h('p', { class: 'se-msg', hidden: true });
        var pick = '';
        var ta = h('textarea', { rows: '2', class: 'se-input', maxlength: '1200', placeholder: 'Optional: what should it be about?' });
        var chips = PLAY_FORMATS.map(function (f) {
            return h('button', {
                type: 'button', class: 'se-chip', text: f[1], title: PLAY_HELP[f[0]], 'aria-pressed': 'false',
                onclick: function (ev) {
                    pick = pick === f[0] ? '' : f[0];
                    chips.forEach(function (c) {
                        var on = c === ev.target && !!pick;
                        c.classList.toggle('se-chip-on', on);
                        c.setAttribute('aria-pressed', String(on));
                    });
                    help.textContent = pick ? PLAY_HELP[pick] : '';
                }
            });
        });
        var help = h('p', { class: 'se-ask-sub', text: '' });
        var from = sourcePick();
        var btn = h('button', {
            type: 'button', class: 'se-btn', text: 'Make it',
            onclick: function () {
                var text = ta.value.trim();
                if (!pick && !text) {
                    showMsg(msg, 'Pick a kind or say what you want first.', 'warn');
                    return;
                }
                runTask('play_make', { format: pick, request: text, source: from.get() }, btn, msg, function (ids, t) {
                    if (ids.length) {
                        showCardMsg(ids[0], t && t.note ? 'Here is the widget you asked for. ' + t.note : 'Here is the widget you asked for.', 'ok');
                    }
                }, ta);
            }
        });
        return h('details', { class: 'se-more se-play-ask', open: livePlays(r).length ? null : true }, [
            h('summary', { text: 'Make another interactive widget' }),
            h('div', { class: 'se-chips' }, chips),
            help,
            ta,
            from.el,
            h('div', { class: 'se-actions' }, [btn]),
            msg
        ]);
    }

    function playSection(r) {
        if (!r.interactives) {
            return null;
        }
        var items = livePlays(r);
        var main = items.filter(function (w) { return w.tier === 'suggested'; });
        var extra = items.filter(function (w) { return w.tier !== 'suggested'; });
        var kids = [];
        if (main.length) {
            kids.push(h('div', { class: 'se-cards' }, main.map(playCard)));
        }
        if (extra.length) {
            kids.push(h('details', { class: 'se-more', open: main.length ? null : true }, [
                h('summary', { text: 'Also possible (' + extra.length + ')' }),
                h('div', { class: 'se-cards' }, extra.map(playCard))
            ]));
        }
        if (!items.length && r.interactive_note) {
            kids.push(h('p', { class: 'se-empty', text: r.interactive_note }));
        }
        if (!/sensitive/i.test(r.interactive_note || '')) {
            kids.push(playAsk(r));
        }
        return section('play', items.length, null, kids);
    }

    function noteLine(text) {
        return h('p', { class: 'se-badge se-note' }, [h('strong', { text: 'Note: ' }), text]);
    }

    function disputedLine(list) {
        return h('p', { class: 'se-badge se-badge-writer', text: 'Uses a figure the data disagrees with: ' + list.map(function (d) {
            return 'the article says ' + d.article_value + (d.data_value ? ', the data says ' + d.data_value : '');
        }).join('; ') + '. See “Figures to fix”.' });
    }

    var TABS = [['all', 'All'], ['fix', 'Fixes'], ['writing', 'Writing'], ['play', 'Interactive'], ['graphic', 'Graphics'], ['widget', 'Stat strips'], ['table', 'Tables'], ['source', 'From your article']];

    function showTab(key) {
        state.tab = key;
        resultsEl.classList.toggle('se-one', key !== 'all');
        Array.prototype.forEach.call(resultsEl.querySelectorAll('.se-section'), function (el) {
            el.hidden = key !== 'all' && el.id !== 'se-section-' + key;
            if (key !== 'all' && !el.hidden) {
                el.open = true;
            }
        });
        Array.prototype.forEach.call(resultsEl.querySelectorAll('.se-tab'), function (el) {
            el.setAttribute('aria-pressed', String(el.getAttribute('data-tab') === key));
        });
        var ask = resultsEl.querySelector('.se-ask');
        if (ask) {
            ask.hidden = ['fix', 'writing', 'play', 'source'].indexOf(key) >= 0;
        }
    }

    function tabBar(counts) {
        var shown = TABS.filter(function (t) { return t[0] === 'all' || counts[t[0]] || resultsHave(t[0]); });
        if (!shown.some(function (t) { return t[0] === state.tab; })) {
            state.tab = 'all';
        }
        return h('div', { class: 'se-tabs', role: 'group', 'aria-label': 'Kinds of add-ons' }, shown.map(function (t) {
            return h('button', {
                type: 'button', class: 'se-tab', 'data-tab': t[0], 'aria-pressed': String(state.tab === t[0]),
                onclick: function () { showTab(t[0]); }
            }, [t[1]].concat(t[0] === 'all' || !counts[t[0]] ? [] : [h('span', { text: String(counts[t[0]]) })]));
        }));
    }

    function resultsHave(key) {
        var r = state.result;
        return !!r && (key === 'play' ? !!r.interactives : key === 'source' && ((r.lines || []).length || (r.paragraphs || []).length) > 0);
    }

    function summary(r, live) {
        var gone = dismissed();
        var counts = {
            fix: (r.checks || []).filter(function (c) { return c.status === 'mismatch'; }).length,
            writing: (r.suggestions || []).filter(function (s) { return gone.indexOf(s.id) < 0; }).length,
            play: livePlays(r).length,
            graphic: live.filter(function (a) { return typeOf(a) === 'graphic'; }).length,
            widget: live.filter(function (a) { return typeOf(a) === 'widget'; }).length,
            table: live.filter(function (a) { return typeOf(a) === 'table'; }).length
        };
        var lines = [];
        if (r.angle) {
            lines.push(h('p', { class: 'se-sum-line' }, [h('strong', { text: 'Angle: ' }), r.angle]));
        }
        if (r.focus) {
            lines.push(h('p', { class: 'se-sum-line' }, [h('strong', { text: 'Your brief: ' }), r.focus]));
        }
        if (r.story_only) {
            lines.push(h('p', { class: 'se-sum-line', text: 'No stats cover this story, so everything here comes from the article itself.' }));
        }
        var checked = (r.checks || []).length;
        if (checked && !counts.fix) {
            lines.push(h('p', { class: 'se-sum-line', text: checked === 1 ? 'The figure checked in your draft matches the data.' : 'All ' + checked + ' figures checked in your draft match the data.' }));
        }
        var notes = [];
        if (r.placement && r.placement.early_hook === false && live.some(function (a) { return a.tier === 'suggested'; })) {
            notes.push('None of the add-ons lands in the first quarter of the article, where most readers leave. Consider moving one up.');
        }
        return h('div', { class: 'se-summary' }, [
            tabBar(counts),
            lines.length ? h('div', { class: 'se-sum-lines' }, lines) : null,
            notes.length ? h('ul', { class: 'se-notes' }, notes.map(function (n) { return h('li', { text: n }); })) : null
        ]);
    }

    function checksSection(checks) {
        var mismatches = checks.filter(function (c) { return c.status === 'mismatch'; });
        var matches = checks.filter(function (c) { return c.status === 'match'; });
        if (!mismatches.length) {
            return null;
        }
        var items = mismatches.map(function (c, ci) {
            var msg = h('p', { class: 'se-msg', hidden: true });
            var fixKey = state.job + ':fix-' + ci;
            return h('div', { class: 'se-check' }, [
                h('p', { class: 'se-quote', text: '“' + c.quote + '”' }),
                h('p', { class: 'se-check-values' }, [
                    'Your draft: ', h('strong', { text: c.article_value }),
                    ' · The data: ', h('strong', { text: c.data_value || '-' })
                ]),
                c.fix_text ? h('div', { class: 'se-actions' }, [
                    h('button', {
                        type: 'button', class: 'se-btn se-btn-primary',
                        text: used[fixKey] ? 'Fixed ✓' : 'Replace with “' + c.fix_text + '”',
                        onclick: function (ev) {
                            replaceText(c.quote, c.fix_text, c.block, ev.target, msg, fixKey, 'fix');
                        }
                    }),
                    h('button', { type: 'button', class: 'se-btn', text: 'Copy', onclick: function (ev) { copyText(c.fix_text, ev.target); } })
                ]) : null,
                hasBlockEditor() ? h('button', {
                    type: 'button', class: 'se-link', text: 'Find in the article',
                    onclick: function () { jumpTo(c.quote, c.block); }
                }) : null,
                msg
            ]);
        });
        return section('fix', mismatches.length, matches.length + ' of ' + checks.length + ' figures checked match the data',
            [h('div', { class: 'se-check-list' }, items)]);
    }

    function taskBusy(msg) {
        if (state.task) {
            showMsg(msg, 'Another change is still being made. Wait for it to finish.', 'warn');
            return true;
        }
        return false;
    }

    function showCardMsg(id, text, kind) {
        var el = resultsEl.querySelector('[data-addon="' + id + '"]');
        var home = el && el.closest('.se-section');
        if (home && home.hidden) {
            showTab(home.id.replace('se-section-', ''));
        }
        if (!el) {
            return;
        }
        var m = el.querySelector('[data-role="card-msg"]');
        if (m) {
            showMsg(m, text, kind);
        }
        var sec = el.closest('details.se-section');
        if (sec && sec.hidden) {
            showTab(sec.id.replace('se-section-', ''));
        }
        if (sec) {
            sec.open = true;
        }
        var more = el.closest('details.se-more');
        if (more) {
            more.open = true;
        }
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    function runTask(action, data, btn, msg, onDone, ta) {
        if (taskBusy(msg)) {
            return;
        }
        var started = Date.now();
        var finish = function () {
            state.task = false;
            btn.disabled = false;
            setBusy(false);
        };
        state.task = true;
        btn.disabled = true;
        runBtn.disabled = true;
        showMsg(msg, 'Working on it…');
        showOffers(msg, [], ta);
        request(action, Object.assign({ job_id: state.job }, data)).then(function (r) {
            var tick = function () {
                request('task', { job_id: state.job, task_id: r.task_id }).then(function (t) {
                    if (t.status === 'queued' || t.status === 'running') {
                        showMsg(msg, 'Working on it… ' + Math.round((Date.now() - started) / 1000) + 's');
                        if (Date.now() - started > 5 * 60 * 1000) {
                            finish();
                            showMsg(msg, 'This is taking much longer than usual. Try again in a minute.', 'error');
                            return;
                        }
                        window.setTimeout(tick, 2500);
                        return;
                    }
                    finish();
                    if (t.status !== 'done' || !t.result) {
                        showMsg(msg, t.error || 'The change could not be made.', 'error');
                        if (ta) {
                            showOffers(msg, t.offers, ta);
                        }
                        return;
                    }
                    state.result = t.result;
                    render();
                    if (onDone) {
                        onDone(t.addon_ids || [], t);
                    }
                }).catch(function (e) {
                    finish();
                    showMsg(msg, e.message, 'error');
                });
            };
            tick();
        }).catch(function (e) {
            finish();
            showMsg(msg, e.message, 'error');
        });
    }

    function undoChange(a, btn, msg) {
        if (taskBusy(msg)) {
            return;
        }
        btn.disabled = true;
        request('undo', { job_id: state.job, addon_id: a.id }).then(function (r) {
            state.result = r.result;
            render();
            if (a.replaces) {
                showCardMsg(a.replaces, 'Back to the earlier version.', 'ok');
            }
        }).catch(function (e) {
            btn.disabled = false;
            showMsg(msg, e.message, 'error');
        });
    }

    function starter(pick) {
        return pick.indexOf('…') < 0 ? pick : pick.split('…')[0].trim() + ' ';
    }

    function askBox() {
        var msg = h('p', { class: 'se-msg', hidden: true });
        var ta = h('textarea', {
            rows: '3', class: 'se-input', maxlength: '1200',
            placeholder: 'e.g. “A timeline of the trade talks” or “Show these calls: Week 3 vs DEN, holding on the winning drive; Week 7 at LAC, a late hit that kept a drive alive”'
        });
        var chips = ASK_PICKS.map(function (p) {
            return h('button', {
                type: 'button', class: 'se-chip', text: p,
                onclick: function () {
                    ta.value = starter(p);
                    ta.focus();
                }
            });
        });
        var from = sourcePick();
        var btn = h('button', {
            type: 'button', class: 'se-btn se-btn-primary', text: 'Make it',
            onclick: function () {
                var text = ta.value.trim();
                if (!text) {
                    showMsg(msg, 'Describe the graphic you want first.', 'warn');
                    return;
                }
                runTask('more', { request: text, source: from.get() }, btn, msg, function (ids) {
                    if (ids.length) {
                        showCardMsg(ids[0], 'Here is the graphic you asked for.', 'ok');
                    }
                }, ta);
            }
        });
        return h('div', { class: 'se-ask' }, [
            h('p', { class: 'se-ask-title', text: 'Ask for another graphic' }),
            h('p', { class: 'se-ask-sub', text: 'Ask for anything about the story. The tool looks it up in our stats, even when your article doesn’t have it: other teams, other seasons, careers, ranks. You can also list your own facts (week, game, what happened) and they will be drawn and marked as yours.' }),
            h('div', { class: 'se-chips' }, chips),
            ta,
            from.el,
            h('div', { class: 'se-actions' }, [btn]),
            msg,
            coverage()
        ]);
    }

    var ASK_PICKS = ['A timeline of how it unfolded', 'Who said what', 'Compare … with the rest of the league', '… season by season', 'His career numbers next to this season', 'Before and after …'];

    var SUGGEST_LABELS = { add: 'Add a fact', sharpen: 'Sharpen a claim', box: 'Key stats box', recap: 'What happened' };

    function suggestionsSection(list) {
        var gone = dismissed();
        var shown = (list || []).filter(function (s) { return gone.indexOf(s.id) < 0; });
        if (!shown.length) {
            return null;
        }
        return section('writing', shown.length, null, [h('div', { class: 'se-suggest-list' }, shown.map(suggestionCard))]);
    }

    function suggestionCard(s) {
        var key = state.job + ':' + s.id;
        var done = !!used[key];
        var msg = h('p', { class: 'se-msg', hidden: true });
        var body;
        if (s.type === 'sharpen') {
            body = h('div', { class: 'se-sg-body' }, [
                h('p', { class: 'se-sg-old' }, [h('span', { class: 'se-sg-tag', text: 'Instead of' }), '“' + s.quote + '”']),
                h('p', { class: 'se-sg-new' }, [h('span', { class: 'se-sg-tag', text: 'Write' }), s.text])
            ]);
        } else if (s.type === 'box' || s.type === 'recap') {
            body = h('div', { class: 'se-sg-body se-sg-box' }, [
                h('p', { class: 'se-sg-box-title', text: s.title }),
                h('ul', {}, (s.items || []).map(function (t) { return h('li', { text: t }); }))
            ]);
        } else {
            body = h('div', { class: 'se-sg-body' }, [h('p', { class: 'se-sg-new', text: s.text })]);
        }
        var primary = s.type === 'sharpen' ? 'Replace in article' : (hasBlockEditor() ? 'Insert after paragraph' : 'Insert at cursor');
        var actions = h('div', { class: 'se-actions' }, [
            h('button', {
                type: 'button', class: 'se-btn se-btn-primary', text: done ? 'Done ✓ Use again' : primary,
                onclick: function (ev) { applySuggestion(s, ev.target, msg); }
            }),
            h('button', { type: 'button', class: 'se-btn', text: 'Copy', onclick: function (ev) { copyText(s.text, ev.target); } }),
            h('button', {
                type: 'button', class: 'se-link', text: 'Dismiss',
                onclick: function () {
                    var d = dismissed();
                    d.push(s.id);
                    storageSet('se-dismissed-' + state.job, d);
                    render();
                }
            })
        ]);
        return h('div', { class: 'se-sg' + (done ? ' se-card-used' : ''), 'data-sugg': s.id }, [
            h('div', { class: 'se-card-head' }, [
                h('span', { class: 'se-type-label', text: SUGGEST_LABELS[s.type] || s.label || 'Suggestion' }),
                s.anchor ? h('button', {
                    type: 'button', class: 'se-where', title: 'Show this spot in the article',
                    onclick: function () { jumpTo(s.quote || s.anchor, s.block); }
                }, [(s.type === 'sharpen' ? 'In: “' : 'After: “') + s.anchor.slice(0, 70) + (s.anchor.length > 70 ? '…' : '') + '”']) : null
            ]),
            s.disputed && s.disputed.length ? disputedLine(s.disputed) : null,
            body,
            s.why ? h('p', { class: 'se-why', text: s.why }) : null,
            actions,
            msg
        ]);
    }

    var NAMED_PUNCT = { rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', apos: "'", nbsp: ' ' };
    var CODE_PUNCT = [39, 160, 8211, 8212, 8216, 8217, 8220, 8221];

    function decodePunct(html) {
        return String(html).replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, function (m, e) {
            if (e.charAt(0) === '#') {
                var hex = e.charAt(1) === 'x' || e.charAt(1) === 'X';
                var code = hex ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
                return CODE_PUNCT.indexOf(code) >= 0 ? String.fromCharCode(code) : m;
            }
            var named = NAMED_PUNCT[e.toLowerCase()];
            return named !== undefined ? named : m;
        });
    }

    function looseRegex(find) {
        var src = '';
        var lastSpace = false;
        String(find).trim().split('').forEach(function (ch) {
            var space = /\s/.test(ch);
            if (space) {
                if (!lastSpace) {
                    src += '[\\s\\u00a0]+';
                }
            } else if (/['’‘]/.test(ch)) {
                src += "['’‘]";
            } else if (/["“”]/.test(ch)) {
                src += '["“”]';
            } else if (/[–—-]/.test(ch)) {
                src += '[-–—]';
            } else if (ch === '&') {
                src += '(?:&|&amp;)';
            } else {
                src += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            }
            lastSpace = space;
        });
        return new RegExp(src);
    }

    function blockHtml(b) {
        var c = b && b.attributes ? b.attributes.content : null;
        if (c === null || c === undefined) {
            return null;
        }
        if (typeof c === 'string') {
            return c;
        }
        return typeof c.toHTMLString === 'function' ? c.toHTMLString() : String(c);
    }

    function markDone(key, btn, msg, text, kind) {
        used[key] = true;
        btn.disabled = false;
        btn.textContent = kind === 'fix' ? 'Fixed ✓' : 'Done ✓ Use again';
        showMsg(msg, text, 'ok');
        var parts = key.split(':');
        request('log_insert', { job_id: state.job, addon_id: parts[parts.length - 1], template: 'suggestion:' + kind }).catch(function () { return null; });
    }

    function decodeEntity(ent) {
        var t = document.createElement('textarea');
        t.innerHTML = ent;
        return t.value;
    }

    function textMap(html) {
        var text = '', from = [], to = [], i = 0;
        while (i < html.length) {
            var ch = html.charAt(i);
            if (ch === '<') {
                var j = html.indexOf('>', i);
                if (j < 0) {
                    break;
                }
                i = j + 1;
                continue;
            }
            if (ch === '&') {
                var m = /^&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/i.exec(html.slice(i, i + 12));
                if (m) {
                    var d = decodeEntity(m[0]);
                    for (var k = 0; k < d.length; k++) {
                        text += d.charAt(k);
                        from.push(i);
                        to.push(i + m[0].length);
                    }
                    i += m[0].length;
                    continue;
                }
            }
            text += ch;
            from.push(i);
            to.push(i + 1);
            i++;
        }
        return { text: text, from: from, to: to };
    }

    function wordsOf(text) {
        var out = [], re = /[A-Za-z0-9]+(?:['’.\-][A-Za-z0-9]+)*/g, m;
        while ((m = re.exec(text))) {
            out.push({ w: m[0].toLowerCase().replace(/’/g, "'"), s: m.index, e: m.index + m[0].length });
        }
        return out;
    }

    function common(a, b) {
        var count = {}, n = 0;
        a.forEach(function (w) { count[w] = (count[w] || 0) + 1; });
        b.forEach(function (w) {
            if (count[w]) {
                count[w]--;
                n++;
            }
        });
        return n;
    }

    var SMALL_WORDS = ['a', 'an', 'the', 'of', 'to', 'in', 'on', 'at', 'for', 'and', 'or', 'but', 'is', 'are', 'was', 'were',
        'has', 'have', 'had', 'be', 'been', 'with', 'by', 'as', 'that', 'this', 'it', 'its', 'his', 'her', 'their', 'so'];

    function closestSpan(text, find, minRecall) {
        var tw = wordsOf(text), qw = wordsOf(find).map(function (x) { return x.w; });
        var key = qw.filter(function (w) { return SMALL_WORDS.indexOf(w) < 0; });
        if (!qw.length || !tw.length || !key.length) {
            return null;
        }
        var best = null;
        for (var len = Math.max(1, qw.length - 2); len <= qw.length * 2 + 1; len++) {
            for (var i = 0; i + len <= tw.length; i++) {
                var win = tw.slice(i, i + len).map(function (x) { return x.w; });
                if (win[0] !== qw[0] && win[len - 1] !== qw[qw.length - 1] && qw.indexOf(win[0]) < 0) {
                    continue;
                }
                if (key.some(function (w) { return win.indexOf(w) < 0; })) {
                    continue;
                }
                var n = common(win, qw);
                var recall = n / qw.length, precision = n / len;
                if (recall < minRecall || precision < 0.5) {
                    continue;
                }
                if (!best || recall > best.recall || (recall === best.recall && precision > best.precision)) {
                    best = { recall: recall, precision: precision, s: tw[i].s, e: tw[i + len - 1].e };
                }
            }
        }
        return best;
    }

    function balanced(fragment) {
        var opens = (fragment.match(/<[a-z][^>]*[^\/]>|<[a-z]>/gi) || []).length;
        var closes = (fragment.match(/<\/[a-z][^>]*>/gi) || []).length;
        return opens === closes;
    }

    function findSpan(html, find, fuzzy) {
        var map = textMap(html);
        var m = looseRegex(find).exec(map.text);
        var span = m ? { s: m.index, e: m.index + m[0].length, exact: true } : null;
        if (!span && fuzzy) {
            var c = closestSpan(map.text, find, fuzzy);
            span = c ? { s: c.s, e: c.e, exact: false } : null;
        }
        if (!span || span.e <= span.s) {
            return null;
        }
        var a = map.from[span.s], b = map.to[span.e - 1];
        if (!balanced(html.slice(a, b))) {
            return null;
        }
        return { a: a, b: b, exact: span.exact, found: map.text.slice(span.s, span.e) };
    }

    function spliced(html, span, replacement) {
        return html.slice(0, span.a) + esc(replacement) + html.slice(span.b);
    }

    function replaceText(find, replacement, blockIndex, btn, msg, key, kind) {
        var done = function (span) {
            markDone(key, btn, msg, span.exact ? 'Replaced in the article.' : 'The words had changed, so the closest match was replaced: “' + span.found + '”. Undo if that’s wrong.', kind);
        };
        if (hasBlockEditor()) {
            var blocks = wp.data.select('core/block-editor').getBlocks();
            var first = findIndex(find, blockIndex);
            var order = [first];
            for (var i = 0; i < blocks.length; i++) {
                if (order.indexOf(i) < 0) {
                    order.push(i);
                }
            }
            var near = [first, first - 1, first + 1].filter(function (x) { return x >= 0 && x < blocks.length; });
            var passes = [{ list: order, fuzzy: 0 }, { list: near, fuzzy: 0.8 }];
            for (var p = 0; p < passes.length; p++) {
                for (var k = 0; k < passes[p].list.length; k++) {
                    var b = blocks[passes[p].list[k]];
                    var html = blockHtml(b);
                    if (!html) {
                        continue;
                    }
                    html = decodePunct(html);
                    var span = findSpan(html, find, passes[p].fuzzy);
                    if (span) {
                        wp.data.dispatch('core/block-editor').updateBlockAttributes(b.clientId, { content: spliced(html, span, replacement) });
                        wp.data.dispatch('core/block-editor').selectBlock(b.clientId);
                        scrollToBlock(b.clientId);
                        done(span);
                        return;
                    }
                }
            }
            showMsg(msg, 'Those words are no longer in the article. Use Copy instead.', 'error');
            return;
        }
        var classic = window.tinymce && tinymce.get('content') && !tinymce.get('content').isHidden() ? tinymce.get('content') : null;
        var ta = classic ? null : document.getElementById('content');
        var content = classic ? decodePunct(classic.getContent()) : (ta ? decodePunct(ta.value) : '');
        var spanC = content ? (findSpan(content, find, 0) || findSpan(content, find, 0.9)) : null;
        if (spanC) {
            var out = spliced(content, spanC, replacement);
            if (classic) {
                classic.setContent(out);
            } else {
                ta.value = out;
            }
            done(spanC);
            return;
        }
        showMsg(msg, 'Those words are no longer in the article. Use Copy instead.', 'error');
    }

    function applySuggestion(s, btn, msg) {
        var key = state.job + ':' + s.id;
        if (s.type === 'sharpen') {
            replaceText(s.quote, s.text, s.block, btn, msg, key, s.type);
            return;
        }
        if (!hasBlockEditor()) {
            if (classicInsert(s.html || esc(s.text))) {
                markDone(key, btn, msg, 'Inserted at the cursor.', s.type);
            } else {
                showMsg(msg, 'Couldn’t reach the editor. Use Copy instead.', 'error');
            }
            return;
        }
        var newBlocks;
        if (s.type === 'box' || s.type === 'recap') {
            newBlocks = [
                wp.blocks.createBlock('core/paragraph', { content: '<strong>' + esc(s.title) + '</strong>' }),
                wp.blocks.createBlock('core/list', {}, (s.items_html || []).map(function (li) {
                    return wp.blocks.createBlock('core/list-item', { content: li });
                }))
            ];
        } else {
            newBlocks = [wp.blocks.createBlock('core/paragraph', { content: s.html || esc(s.text) })];
        }
        var index = findIndex(s.anchor, s.block);
        wp.data.dispatch('core/block-editor').insertBlocks(newBlocks, index + 1, undefined, true);
        window.setTimeout(function () { scrollToBlock(newBlocks[0].clientId); }, 150);
        markDone(key, btn, msg, 'Inserted after the paragraph.', s.type);
    }

    function copyText(text, btn, after) {
        var old = btn.textContent;
        var done = function () {
            btn.textContent = 'Copied';
            window.setTimeout(function () { btn.textContent = old; }, 1500);
            if (after) {
                after();
            }
        };
        var ask = function () {
            window.prompt('Copy this:', text);
            if (after) {
                after();
            }
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(done).catch(ask);
        } else {
            ask();
        }
    }

    function sourceLine(a) {
        var feeds = [];
        (a.sources || []).forEach(function (s) {
            var label = FEED_LABELS[s.feed] || s.feed;
            if (feeds.indexOf(label) < 0) {
                feeds.push(label);
            }
        });
        return (a.source_line || '') + (feeds.length ? ' · ' + feeds.join(', ') : '');
    }

    function preview(a) {
        if (a.kind === 'image' && a.image) {
            return h('a', { href: a.image.url, target: '_blank', rel: 'noopener', class: 'se-preview' }, [
                h('img', { src: a.image.url, alt: a.alt || '', loading: 'lazy' })
            ]);
        }
        if (a.kind === 'table' && a.table) {
            var marked = a.table.highlight || [];
            return h('div', { class: 'se-table-block' }, [
                h('div', { class: 'se-table-wrap' }, [
                    h('table', { class: 'se-table' }, [
                        h('thead', {}, [h('tr', {}, a.table.header.map(function (c) { return h('th', { text: c }); }))]),
                        h('tbody', {}, a.table.body.map(function (row, i) {
                            return h('tr', { class: marked[i] ? 'se-row-key' : null }, row.map(function (c) { return h('td', { text: c }); }));
                        }))
                    ])
                ]),
                a.image ? h('a', { href: a.image.url, target: '_blank', rel: 'noopener', class: 'se-link', text: 'See it as a graphic' }) : null
            ]);
        }
        return null;
    }

    function fieldsFor(a) {
        if (a.kind === 'table') {
            return a.image
                ? [['caption', 'Title line'], ['kicker', 'Kicker (graphic)'], ['headline', 'Headline (graphic)'], ['headline_accent', 'Headline accent (graphic)']]
                : [['caption', 'Title line']];
        }
        if (a.size === 'widget') {
            return [['kicker', 'Kicker'], ['caption', 'Caption under the image'], ['alt', 'Alt text']];
        }
        var f = [['kicker', 'Kicker'], ['headline', 'Headline'], ['headline_accent', 'Headline accent (blue)']];
        if (['bar_series', 'compare_bars', 'leaderboard'].indexOf(a.template) >= 0 || (a.text && a.text.subhead)) {
            f.push(['subhead', 'Subhead']);
        }
        f.push(['caption', 'Caption under the image'], ['alt', 'Alt text']);
        return f;
    }

    function quickPicks(a) {
        var nfl = (state.result && state.result.league) === 'nfl';
        var games = ['Use only the last 3 games', 'Use the last 5 games', 'Show every game this season'];
        var picks = {
            series: games.concat(nfl ? ['Highlight Weeks … to …', 'Label each bar with the starting QB'] : ['Label each game with who was missing']),
            form: ['Use the last 3 games', 'Use the last 8 games'],
            split: ['Change the games on each side: …'],
            stat: ['Use a more telling stat than the season total', 'Compare with the league average', 'Per game instead of the season total'],
            rank: ['Per game instead of the season total', 'Rank all players, not one position', 'Use a more telling stat'],
            versus: ['Per game instead of totals', 'Compare with last season instead', 'Use these stats: …'],
            compare: ['Per game instead of totals', 'Add last season for comparison'],
            key_numbers: ['Use more telling stats', 'Use these numbers: …'],
            table: ['Only the last 5 games', 'Fewer columns: keep …', 'Mark the row for …'],
            status: [],
            context: [],
            timeline: ['Fewer steps', 'Start earlier in the story', 'Add what comes next', 'Make a different moment the key one: …', 'Add these events: …'],
            voices: ['Shorter parts of each quote', 'Only … and …', 'Add another voice: …', 'Split them by side'],
            statline: ['Compare with the season average', 'Compare with last season', 'Use these numbers: …'],
            claim: ['Use different numbers: …', 'Quote a different line: …', 'Make the verdict more cautious'],
            turning_point: ['Split at a different date: …', 'Show more games before', 'Use a different stat: …'],
            history: ['Use a different stat: …', 'Go back fewer seasons']
        };
        if (a.recipe === 'table' && (a.refs || []).length) {
            return ['Fewer rows', 'Add a row: …', 'Mark the row for …', 'Fewer columns: keep …'];
        }
        return picks[a.recipe] || [];
    }

    function changeBox(a) {
        var msg = h('p', { class: 'se-msg', hidden: true });
        var ta = h('textarea', {
            rows: '2', class: 'se-input', maxlength: '1200',
            placeholder: 'e.g. “Start with the injury, drop the last step” or “Use Weeks 8 to 10”'
        });
        var chips = quickPicks(a).map(function (p) {
            return h('button', {
                type: 'button', class: 'se-chip', text: p,
                onclick: function () {
                    ta.value = starter(p);
                    ta.focus();
                }
            });
        });
        var btn = h('button', {
            type: 'button', class: 'se-btn se-btn-primary', text: 'Make this change',
            onclick: function () {
                var text = ta.value.trim();
                if (!text) {
                    showMsg(msg, 'Say what you want changed first.', 'warn');
                    return;
                }
                runTask('revise', { addon_id: a.id, request: text }, btn, msg, function (ids) {
                    if (ids.length) {
                        showCardMsg(ids[0], 'Changed. Undo brings back the earlier version.', 'ok');
                    }
                });
            }
        });
        return h('details', { class: 'se-change' }, [
            h('summary', { text: 'Change this ' + (typeOf(a) === 'table' ? 'table' : typeOf(a) === 'widget' ? 'strip' : 'graphic') }),
            h('p', { class: 'se-change-sub', text: 'Tell the tool what to change: the steps, the quotes, the games, the stat, a comparison, the words. It redraws it with the same checks, in about half a minute.' }),
            chips.length ? h('div', { class: 'se-chips' }, chips) : null,
            ta,
            h('div', { class: 'se-actions' }, [btn]),
            msg
        ]);
    }

    function card(a) {
        var key = state.job + ':' + a.id;
        var inserted = !!used[key];
        var msg = h('p', { class: 'se-msg', hidden: true, 'data-role': 'card-msg' });
        var inputs = {};
        var type = typeOf(a);
        var editor = h('details', { class: 'se-edit' }, [h('summary', { text: 'Edit the words' })]);
        fieldsFor(a).forEach(function (f) {
            var value = f[0] === 'caption' && type === 'table' ? ((a.text && a.text.caption) || '')
                : f[0] === 'caption' ? (a.caption || (a.text && a.text.caption) || '')
                : f[0] === 'alt' ? (a.alt || (a.text && a.text.alt) || '')
                : ((a.text && a.text[f[0]]) || '');
            var input = f[0] === 'subhead' || f[0] === 'alt' || f[0] === 'caption'
                ? h('textarea', { rows: '2' })
                : h('input', { type: 'text' });
            input.value = value;
            inputs[f[0]] = input;
            editor.appendChild(h('label', { class: 'se-field' }, [h('span', { text: f[1] }), input]));
        });
        if (a.kind === 'image' || a.image) {
            editor.appendChild(h('button', {
                type: 'button', class: 'se-btn', text: a.kind === 'table' ? 'Update table' : 'Update graphic',
                onclick: function (ev) { rerender(a, inputs, ev.target, msg); }
            }));
        }

        var where = a.placement || {};
        var actions = h('div', { class: 'se-actions' }, [
            h('button', {
                type: 'button', class: 'se-btn se-btn-primary', text: inserted ? 'Inserted ✓ Insert again' : (type === 'table' ? 'Insert as table' : 'Insert at suggested spot'),
                onclick: function (ev) { insert(a, inputs, 'suggested', ev.target, msg); }
            }),
            type === 'table' && a.image ? h('button', {
                type: 'button', class: 'se-btn', text: 'Insert as graphic',
                onclick: function (ev) { insert(a, inputs, 'suggested', ev.target, msg, true); }
            }) : null,
            hasBlockEditor() ? h('button', {
                type: 'button', class: 'se-btn', text: 'Insert after selected block',
                onclick: function (ev) { insert(a, inputs, 'selected', ev.target, msg); }
            }) : null,
            h('button', {
                type: 'button', class: 'se-btn', text: 'Copy HTML',
                onclick: function (ev) { copyHtml(a, ev.target, msg); }
            }),
            a.image ? h('button', {
                type: 'button', class: 'se-btn', text: 'Download PNG',
                title: 'Save the graphic as a full-size PNG to upload to WordPress yourself.',
                onclick: function (ev) { downloadPng(a, ev.target, msg); }
            }) : null,
            h('button', {
                type: 'button', class: 'se-link', text: 'Dismiss',
                onclick: function () {
                    var d = dismissed();
                    d.push(a.id);
                    storageSet('se-dismissed-' + state.job, d);
                    render();
                }
            })
        ]);

        var badges = [];
        if (!a.request && a.spec && a.spec.asked && state.result && state.result.focus) {
            badges.push(h('p', { class: 'se-badge se-badge-request', text: 'From your brief' }));
        }
        if (a.request) {
            badges.push(h('p', { class: 'se-badge se-badge-request' }, [
                h('strong', { text: a.replaces ? 'Changed: ' : 'You asked: ' }), '“' + a.request + '” ',
                h('button', {
                    type: 'button', class: 'se-link', text: a.replaces ? 'Undo' : 'Remove',
                    onclick: function (ev) { undoChange(a, ev.target, msg); }
                })
            ]));
        }
        if (a.writer_figures) {
            badges.push(h('p', { class: 'se-badge se-badge-writer', text: 'Uses your own facts or figures. They are not checked against the data, so double-check them.' }));
        }
        if (a.note) {
            badges.push(noteLine(a.note));
        }
        if (a.disputed && a.disputed.length) {
            badges.push(disputedLine(a.disputed));
        }

        return h('div', { class: 'se-card se-card-' + type + (inserted ? ' se-card-used' : ''), 'data-addon': a.id }, [
            h('div', { class: 'se-card-head' }, [
                h('span', { class: 'se-type-label', text: TEMPLATE_LABELS[a.template] || a.template }),
                where.anchor ? h('button', {
                    type: 'button', class: 'se-where', title: 'Show this spot in the article',
                    onclick: function () { jumpTo(where.anchor, where.after_block); }
                }, ['Goes after: “' + where.anchor.slice(0, 70) + (where.anchor.length > 70 ? '…' : '') + '”']) : null
            ]),
            badges.length ? h('div', { class: 'se-badges' }, badges) : null,
            preview(a),
            h('p', { class: 'se-why', text: a.why }),
            actions,
            changeBox(a),
            editor,
            msg,
            h('p', { class: 'se-source', text: sourceLine(a) })
        ]);
    }

    function showMsg(msg, text, kind) {
        msg.hidden = !text;
        msg.className = 'se-msg' + (kind ? ' se-msg-' + kind : '');
        msg.textContent = text || '';
    }

    function currentText(inputs) {
        var out = {};
        Object.keys(inputs).forEach(function (k) {
            out[k] = inputs[k].value;
        });
        return out;
    }

    function rerender(a, inputs, btn, msg) {
        btn.disabled = true;
        showMsg(msg, 'Redrawing…');
        request('render', { job_id: state.job, addon_id: a.id, text: JSON.stringify(currentText(inputs)) })
            .then(function (r) {
                var idx = state.result.addons.findIndex(function (x) { return x.id === a.id; });
                if (idx >= 0) {
                    state.result.addons[idx] = r.addon;
                }
                render();
                var cardEl = resultsEl.querySelector('[data-addon="' + a.id + '"] .se-msg');
                if (cardEl) {
                    showMsg(cardEl, r.warnings && r.warnings.length
                        ? 'Updated. Check: ' + r.warnings.join('; ')
                        : 'Updated.', r.warnings && r.warnings.length ? 'warn' : 'ok');
                }
            })
            .catch(function (e) {
                btn.disabled = false;
                showMsg(msg, e.message, 'error');
            });
    }

    function blockText(block) {
        var html = '';
        try {
            html = wp.blocks.getBlockContent(block);
        } catch (e) {
            html = '';
        }
        var doc = new DOMParser().parseFromString(html, 'text/html');
        var text = doc.body.textContent || '';
        var img = doc.querySelector('img');
        if (!text.trim() && img) {
            text = img.getAttribute('alt') || '';
        }
        return norm(text);
    }

    function findIndex(anchor, fallbackIndex) {
        var blocks = wp.data.select('core/block-editor').getBlocks();
        var a = norm(anchor);
        var texts = blocks.map(blockText);
        var probes = [a.slice(0, 60), a.slice(0, 35)];
        for (var p = 0; p < probes.length; p++) {
            if (!probes[p]) {
                continue;
            }
            for (var i = 0; i < texts.length; i++) {
                if (texts[i].indexOf(probes[p]) === 0 || texts[i].indexOf(probes[p]) > -1) {
                    return i;
                }
            }
        }
        if (typeof fallbackIndex === 'number') {
            var seen = -1;
            for (var j = 0; j < blocks.length; j++) {
                if (texts[j] || blocks[j].name === 'core/image') {
                    seen++;
                }
                if (seen === fallbackIndex) {
                    return j;
                }
            }
        }
        return blocks.length - 1;
    }

    function scrollToBlock(clientId) {
        var sel = '[data-block="' + clientId + '"]';
        var el = document.querySelector(sel);
        if (!el) {
            var frame = document.querySelector('iframe[name="editor-canvas"]');
            if (frame && frame.contentDocument) {
                el = frame.contentDocument.querySelector(sel);
            }
        }
        if (el && el.scrollIntoView) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }

    function jumpTo(anchor, index) {
        if (!hasBlockEditor()) {
            return;
        }
        var blocks = wp.data.select('core/block-editor').getBlocks();
        var i = findIndex(anchor, index);
        var b = blocks[i];
        if (b) {
            wp.data.dispatch('core/block-editor').selectBlock(b.clientId);
            scrollToBlock(b.clientId);
        }
    }

    function tableBlock(a, caption) {
        var marked = a.table.highlight || [];
        return wp.blocks.createBlock('core/table', {
            hasFixedLayout: false,
            head: [{ cells: a.table.header.map(function (c) { return { content: esc(c), tag: 'th' }; }) }],
            body: a.table.body.map(function (row, i) {
                return { cells: row.map(function (c) {
                    return { content: marked[i] && c ? '<strong>' + esc(c) + '</strong>' : esc(c), tag: 'td' };
                }) };
            }),
            caption: esc(caption)
        });
    }

    function insertBlockAt(block, mode, a) {
        var be = wp.data.select('core/block-editor');
        var blocks = be.getBlocks();
        var index;
        if (mode === 'selected') {
            var sel = be.getSelectedBlockClientId();
            var root = sel ? be.getBlockHierarchyRootClientId(sel) : null;
            index = root ? be.getBlockIndex(root) : blocks.length - 1;
        } else {
            index = findIndex((a.placement || {}).anchor, (a.placement || {}).after_block);
        }
        wp.data.dispatch('core/block-editor').insertBlocks(block, index + 1, undefined, true);
        window.setTimeout(function () { scrollToBlock(block.clientId); }, 150);
    }

    function classicInsert(html) {
        if (typeof window.send_to_editor === 'function') {
            window.send_to_editor(html);
            return true;
        }
        var ta = document.getElementById('content');
        if (ta) {
            ta.value += '\n' + html;
            return true;
        }
        return false;
    }

    function markUsed(a, btn, msg, text) {
        used[state.job + ':' + a.id] = true;
        btn.disabled = false;
        btn.textContent = btn.textContent.indexOf('graphic') >= 0 ? 'Inserted ✓ Insert graphic again' : 'Inserted ✓ Insert again';
        var cardEl = resultsEl.querySelector('[data-addon="' + a.id + '"]');
        if (cardEl) {
            cardEl.classList.add('se-card-used');
        }
        showMsg(msg, text, 'ok');
    }

    function tableCaption(a, raw) {
        if (raw === ((a.text && a.text.caption) || '')) {
            return a.caption || '';
        }
        var line = [raw, a.notice].filter(Boolean).join(' ');
        return line ? line + ' (' + a.source_line + ')' : a.source_line;
    }

    function insert(a, inputs, mode, btn, msg, asGraphic) {
        var text = currentText(inputs);
        var caption = text.caption !== undefined ? text.caption : (a.caption || '');
        var alt = text.alt !== undefined ? text.alt : (a.alt || '');
        btn.disabled = true;
        if (a.kind === 'table' && asGraphic) {
            caption = [caption, a.notice].filter(Boolean).join(' ');
        }
        if (a.kind === 'table' && !asGraphic) {
            if (hasBlockEditor()) {
                insertBlockAt(tableBlock(a, tableCaption(a, caption)), mode, a);
            } else {
                classicInsert(a.html);
            }
            request('log_insert', { job_id: state.job, addon_id: a.id, template: a.template }).catch(function () { return null; });
            markUsed(a, btn, msg, 'Table inserted.');
            return;
        }
        showMsg(msg, 'Adding the image to the media library…');
        request('insert_image', { job_id: state.job, addon_id: a.id, alt: alt, caption: caption })
            .then(function (img) {
                if (hasBlockEditor()) {
                    insertBlockAt(wp.blocks.createBlock('core/image', {
                        id: img.id,
                        url: img.url,
                        alt: alt,
                        caption: esc(caption),
                        sizeSlug: 'large',
                        linkDestination: 'none'
                    }), mode, a);
                } else {
                    var tag = '<img class="size-large wp-image-' + img.id + '" src="' + esc(img.url) + '" alt="' + esc(alt) + '"'
                        + (img.width ? ' width="' + img.width + '" height="' + img.height + '"' : '') + ' />';
                    classicInsert(caption
                        ? '[caption id="attachment_' + img.id + '" align="alignnone" width="' + (img.width || 1200) + '"]' + tag + ' ' + esc(caption) + '[/caption]'
                        : tag);
                }
                markUsed(a, btn, msg, 'Inserted. The image is in the media library.');
            })
            .catch(function (e) {
                btn.disabled = false;
                showMsg(msg, e.message, 'error');
            });
    }

    var savedImages = {};

    function downloadPng(a, btn, msg) {
        btn.disabled = true;
        showMsg(msg, 'Preparing the PNG…');
        request('download_image', { job_id: state.job, addon_id: a.id }).then(function (r) {
            btn.disabled = false;
            var link = h('a', { href: r.url, download: r.name || 'graphic.png', hidden: true });
            document.body.appendChild(link);
            link.click();
            link.remove();
            showMsg(msg, 'Downloaded. Upload it to the WordPress media library to use it in an article.', 'ok');
        }).catch(function (e) {
            btn.disabled = false;
            showMsg(msg, e.message, 'error');
        });
    }

    function copyHtml(a, btn, msg) {
        if (a.kind === 'table' || !a.image) {
            copyText(a.html || '', btn);
            return;
        }
        var key = a.image.key || a.image.url;
        btn.disabled = true;
        showMsg(msg, 'Saving the image…');
        (savedImages[key] ? Promise.resolve(savedImages[key]) : request('insert_image', {
            job_id: state.job, addon_id: a.id, alt: a.alt || '', caption: a.caption || '', copy: '1'
        })).then(function (img) {
            savedImages[key] = img;
            btn.disabled = false;
            var src = esc(new URL(img.url, window.location.href).href);
            var html = (a.html || '').replace(/(<img\b[^>]*?\bsrc=")[^"]*"/, function (all, head) { return head + src + '"'; });
            copyText(html, btn, function () {
                showMsg(msg, S.copyNote || 'Copied. The image is in the media library.', S.copyNote ? 'warn' : 'ok');
            });
        }).catch(function (e) {
            btn.disabled = false;
            showMsg(msg, e.message, 'error');
        });
    }

    // Step 1: the writer's brief, written before anything is made. The service plans the data, pulls the stats and
    // designs the whole set from it (sent as "focus", the field the service has always read).
    var BRIEF_MAX = 2000;
    var BRIEF_IDEAS = [
        { label: 'This season vs. past seasons', text: 'Set his numbers this season against his last three seasons, then show where he ranks among his peers.' },
        { label: 'Timeline of the whole story', text: 'A timeline of how this unfolded, from where it began to now, with the numbers at each step.' },
        { label: 'Compare players side by side', text: 'Compare … and … side by side on the same stats, this season and over their careers.' },
        { label: 'Where he ranks', text: 'Show where he ranks among players at his position this season.' },
        { label: 'Use my figures', text: 'Use these figures: …' },
        { label: 'Only data graphics', text: 'Only data graphics: no timelines or quote boards.' },
        { label: 'Two graphics at most', text: 'Two graphics at most.' }
    ];
    var focusEl = document.getElementById('se-focus');
    var briefCount = h('span', { class: 'se-brief-count' });
    var skipBtn = h('button', { type: 'button', class: 'se-link se-brief-skip', text: 'Skip and let the tool choose' });

    function briefCounted() {
        var n = focusEl.value.length;
        briefCount.textContent = n ? n + ' / ' + BRIEF_MAX : '';
    }

    function addIdea(text) {
        var cur = focusEl.value.replace(/\s+$/, '');
        focusEl.value = (cur ? cur + '\n' : '') + text;
        var from = focusEl.value.length - text.length;
        var gap = focusEl.value.indexOf('…', from);
        focusEl.focus();
        focusEl.setSelectionRange(gap >= 0 ? gap : focusEl.value.length, gap >= 0 ? gap + 1 : focusEl.value.length);
        storageSet(focusKey, focusEl.value);
        briefCounted();
        if (statusEl.textContent.indexOf('Start with step 1') === 0) {
            setStatus('');
        }
    }

    if (!focusEl) {
        focusEl = h('textarea', {
            id: 'se-focus', rows: '4', class: 'se-input se-brief-input', maxlength: String(BRIEF_MAX),
            placeholder: 'e.g. “Compare Penix and Jones side by side on passer rating, this season and over their careers. No playoff odds.” or “Show how much Carter has improved since his rookie year.”'
        });
    }
    var head = panel.querySelector('.se-head');
    var actions = h('div', { class: 'se-head-actions se-brief-actions' });
    var brief = h('div', { class: 'se-brief' }, [
        h('div', { class: 'se-brief-head' }, [
            h('span', { class: 'se-step', text: 'Step 1' }),
            h('label', { class: 'se-focus-label', for: 'se-focus', text: 'What should the graphics show?' })
        ]),
        h('span', { class: 'se-focus-hint', text: 'Tell the tool before it starts: the graphics, comparisons and stats you want, numbers of your own to use, and what to leave out. It plans the data and designs every graphic from this.' }),
        focusEl,
        h('div', { class: 'se-brief-row' }, [
            h('div', { class: 'se-chips se-brief-ideas' }, BRIEF_IDEAS.map(function (x) {
                return h('button', { type: 'button', class: 'se-chip', text: '+ ' + x.label, title: x.text, onclick: function () { addIdea(x.text); } });
            })),
            briefCount
        ]),
        h('div', { class: 'se-brief-go' }, [actions, skipBtn])
    ]);
    if (head && head.parentNode) {
        head.parentNode.insertBefore(brief, head.nextSibling);
    }
    var focusKey = 'se-focus-' + S.postId;
    if (!focusEl.value) {
        focusEl.value = storageGet(focusKey) || '';
    }
    focusEl.addEventListener('input', function () {
        storageSet(focusKey, focusEl.value);
        briefCounted();
        if (statusEl.textContent.indexOf('Start with step 1') === 0) {
            setStatus('');
        }
    });
    briefCounted();

    freshBtn = h('button', {
        type: 'button', class: 'se-btn', id: 'se-fresh', text: 'Run fresh', hidden: true,
        title: 'Run the article again from scratch with the latest version of the tool. Earlier runs stay available to compare.'
    });
    actions.appendChild(runBtn);
    actions.appendChild(freshBtn);
    runsEl = h('div', { class: 'se-runs', hidden: true });
    statusEl.parentNode.insertBefore(runsEl, statusEl);
    if (state.job) {
        addRun(state.job);
    }

    function briefFirst() {
        if (state.job || focusEl.value.trim()) {
            return true;
        }
        setStatus('Start with step 1: write what the graphics should show, or choose “Skip and let the tool choose”.', 'error');
        focusEl.focus();
        return false;
    }

    runBtn.addEventListener('click', function () { if (briefFirst()) { start(false); } });
    freshBtn.addEventListener('click', function () { start(true); });
    skipBtn.addEventListener('click', function () { start(false, true); });
    setBusy(false);
    if (state.job) {
        poll();
    }
})();
