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
    var state = { job: S.jobId || '', result: null, polling: false, startedAt: 0, task: false, tab: 'all', reused: false, open: null, pane: {}, storyTries: 0, makeKind: 'graphic' };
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
        season_bars: 'Season by season',
        season_panels: 'Season by season',
        data_timeline: 'Timeline',
        outlook_card: 'Outlook'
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

    var RETRYABLE = { status: true, task: true, play: true, revise: true, more: true, play_make: true, story_ask: true, play_publish: true, image_publish: true };
    var KEYED = { revise: true, more: true, play_make: true, story_ask: true };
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

    var STEPS = [['plan', 'Reading the story'], ['fetch', 'Pulling the stats'], ['design', 'Building the graphics'], ['render', 'Drawing them']];

    function setStatus(text, kind) {
        statusEl.hidden = !text;
        statusEl.className = 'se-status' + (kind ? ' se-status-' + kind : '');
        statusEl.textContent = text || '';
    }

    // While a run is going: the four stages in a row, the current one marked, so the wait reads as progress.
    function showProgress(stage, secs) {
        var at = 0;
        STEPS.forEach(function (s, i) {
            if (s[0] === stage) {
                at = i;
            }
        });
        if (stage === 'finished') {
            at = STEPS.length - 1;
        }
        statusEl.hidden = false;
        statusEl.className = 'se-status se-progress';
        statusEl.innerHTML = '';
        statusEl.appendChild(h('ol', { class: 'se-stages' }, STEPS.map(function (s, i) {
            return h('li', { class: i < at ? 'se-stage-done' : i === at ? 'se-stage-now' : null, text: s[1] });
        })));
        statusEl.appendChild(h('span', { class: 'se-secs', text: secs ? secs + 's' : '' }));
    }

    function setBusy(busy) {
        runBtn.disabled = busy || panel.getAttribute('data-configured') !== '1';
        runBtn.textContent = busy ? 'Working…' : (state.job ? 'Run again' : 'Make graphics');
        if (freshBtn) {
            freshBtn.disabled = runBtn.disabled;
        }
        panel.classList.toggle('se-has-run', !!state.job);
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
        var sel = h('select', { class: 'se-input se-runs-select', 'aria-label': 'Earlier runs of this article', title: 'Earlier runs of this article: switch between them to compare' }, list.map(function (id, i) {
            return h('option', { value: id, selected: id === state.job, text: runTime(id) + (i === 0 ? ' (latest)' : '') });
        }));
        sel.disabled = state.polling;
        sel.addEventListener('change', function () { showRun(sel.value); });
        runsEl.appendChild(sel);
    }

    function showRun(id) {
        if (!id || id === state.job || state.polling) {
            return;
        }
        state.job = id;
        state.result = null;
        state.startedAt = 0;
        state.reused = false;
        state.open = null;
        state.storyTries = 0;
        resultsEl.innerHTML = '';
        poll();
    }

    function start(fresh) {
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
            focus: focusEl ? focusEl.value.trim() : '',
            photo_id: data.photo || '',
            fresh: fresh ? '1' : ''
        }).then(function (r) {
            state.job = r.job_id;
            state.startedAt = Date.now();
            state.reused = !!r.reused;
            state.open = null;
            state.storyTries = 0;
            addRun(r.job_id);
            resultsEl.innerHTML = '';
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
                showProgress(r.stage, secs);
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
                setStatus('This is the saved result from ' + runTime(state.job) + ': the article hasn’t changed since. “Run fresh” makes a new one with the latest version of the tool.', 'info');
            }
            state.reused = false;
        }).catch(function (e) {
            state.polling = false;
            setBusy(false);
            setStatus(e.message, 'error');
        });
    }

    // ---------------------------------------------------------------------------------------------------------------
    // The results, as one calm column: the story on top, then a short row for each thing made. A row opens into its
    // picture and one editor with two ways to change it: by hand, or by asking.
    // ---------------------------------------------------------------------------------------------------------------

    var KINDS = [['all', 'All'], ['graphic', 'Graphics'], ['play', 'Interactive'], ['writing', 'Writing'], ['fix', 'Fixes']];
    var ROLE_NAMES = { open: 'The finding', proof: 'The proof', turn: 'The turn', concede: 'Fair point', close: 'What it means' };

    function typeOf(a) {
        if (a.kind === 'table') {
            return 'table';
        }
        return a.size === 'widget' ? 'widget' : 'graphic';
    }

    function typeWord(a) {
        return typeOf(a) === 'table' ? 'table' : typeOf(a) === 'widget' ? 'strip' : 'graphic';
    }

    function liveAddons(r) {
        var gone = dismissed();
        return (r.addons || []).filter(function (a) { return !a.replaced_by && gone.indexOf(a.id) < 0; });
    }

    function storyWidget(r) {
        return (r.interactives || []).filter(function (w) { return w.format === 'walk'; })[0] || null;
    }

    function clip(text, n) {
        var s = String(text || '').replace(/\s+/g, ' ').trim();
        return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s;
    }

    // *runs* between asterisks are the turn of a line: shown stronger.
    function rich(tag, cls, text) {
        var el = h(tag, { class: cls });
        String(text || '').split('*').forEach(function (part, i) {
            if (part) {
                el.appendChild(i % 2 ? h('b', { text: part }) : document.createTextNode(part));
            }
        });
        return el;
    }

    function titleOf(a) {
        var t = a.text || {};
        var head = [t.headline, t.headline_accent].filter(Boolean).join(' ');
        if (typeOf(a) === 'table') {
            return t.caption || head || 'Table';
        }
        return head || t.kicker || clip(a.alt, 80) || TEMPLATE_LABELS[a.template] || 'Graphic';
    }

    function isOpen(id) {
        return state.open === id;
    }

    function toggleOpen(id, pane) {
        if (pane) {
            state.pane[id] = pane;
        }
        state.open = state.open === id && !pane ? null : id;
        render();
        var el = resultsEl.querySelector('[data-addon="' + id + '"]');
        if (el && state.open === id) {
            el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    }

    function closeMenus(except) {
        Array.prototype.forEach.call(panel.querySelectorAll('details.se-menu[open]'), function (m) {
            if (m !== except) {
                m.open = false;
            }
        });
    }

    document.addEventListener('click', function (ev) {
        closeMenus(ev.target && ev.target.closest ? ev.target.closest('details.se-menu') : null);
    });

    function menu(label, items) {
        var box = h('details', { class: 'se-menu' }, [h('summary', { class: 'se-btn se-btn-quiet', text: label })]);
        box.appendChild(h('div', { class: 'se-menu-list', role: 'menu' }, items.filter(Boolean).map(function (it) {
            return h('button', {
                type: 'button', class: 'se-menu-item', role: 'menuitem', text: it[0], title: it[2] || null,
                onclick: function (ev) {
                    box.open = false;
                    it[1](ev.target);
                }
            });
        })));
        return box;
    }

    function chip(text, cls, title) {
        return h('span', { class: 'se-tag' + (cls ? ' ' + cls : ''), text: text, title: title || null });
    }

    function whereChip(where) {
        if (!where || !where.anchor) {
            return null;
        }
        return h('button', {
            type: 'button', class: 'se-where', title: 'Show this spot in the article',
            onclick: function (ev) {
                ev.stopPropagation();
                jumpTo(where.anchor, where.after_block);
            }
        }, ['After “' + clip(where.anchor, 44) + '”']);
    }

    function dismiss(id) {
        var d = dismissed();
        d.push(id);
        storageSet('se-dismissed-' + state.job, d);
        if (state.open === id) {
            state.open = null;
        }
        render();
    }

    function group(key, title, count, kids) {
        return h('section', { class: 'se-group se-group-' + key, 'data-kind': key }, [
            h('h3', { class: 'se-group-title' }, [title, h('span', { class: 'se-count', text: String(count) })])
        ].concat(kids));
    }

    function showTab(key) {
        state.tab = key;
        Array.prototype.forEach.call(resultsEl.querySelectorAll('.se-group'), function (el) {
            el.hidden = key !== 'all' && el.getAttribute('data-kind') !== key;
        });
        Array.prototype.forEach.call(resultsEl.querySelectorAll('.se-tab'), function (el) {
            el.setAttribute('aria-pressed', String(el.getAttribute('data-tab') === key));
        });
        Array.prototype.forEach.call(resultsEl.querySelectorAll('.se-story, .se-make'), function (el) {
            el.hidden = key === 'writing' || key === 'fix';
        });
    }

    function overview(r, counts) {
        var shown = KINDS.filter(function (t) { return t[0] === 'all' || counts[t[0]]; });
        if (!shown.some(function (t) { return t[0] === state.tab; })) {
            state.tab = 'all';
        }
        var says = [];
        if (r.story_only) {
            says.push('No stats cover this story, so everything here comes from the article itself.');
        }
        var checked = (r.checks || []).length;
        if (checked && !counts.fix) {
            says.push(checked === 1 ? 'The figure checked in your draft matches the data.' : 'All ' + checked + ' figures checked in your draft match the data.');
        }
        if (r.placement && r.placement.early_hook === false && liveAddons(r).some(function (a) { return a.tier === 'suggested'; })) {
            says.push('Nothing lands in the first quarter of the article, where most readers leave: consider moving one up.');
        }
        return h('div', { class: 'se-overview' }, [
            shown.length > 2 ? h('div', { class: 'se-tabs', role: 'group', 'aria-label': 'Show' }, shown.map(function (t) {
                return h('button', {
                    type: 'button', class: 'se-tab', 'data-tab': t[0], 'aria-pressed': String(state.tab === t[0]),
                    onclick: function () { showTab(t[0]); }
                }, [t[1]].concat(t[0] === 'all' ? [] : [h('span', { text: String(counts[t[0]]) })]));
            })) : null,
            says.length ? h('p', { class: 'se-says', text: says.join(' ') }) : null,
            r.note ? noteLine(r.note) : null
        ]);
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
        var plays = livePlays(r).filter(function (w) { return w.format !== 'walk'; });
        var sugg = (r.suggestions || []).filter(function (s) { return gone.indexOf(s.id) < 0; });
        var fixes = (r.checks || []).filter(function (c) { return c.status === 'mismatch'; });
        var counts = { graphic: live.length, play: plays.length, writing: sugg.length, fix: fixes.length };
        resultsEl.appendChild(overview(r, counts));
        if (fixes.length) {
            resultsEl.appendChild(group('fix', 'Figures to fix', fixes.length, [h('div', { class: 'se-rows' }, fixes.map(fixRow))]));
        }
        var story = storyBlock(r, live);
        if (story) {
            resultsEl.appendChild(story);
        }
        if (live.length) {
            var order = function (a, b) { return ((a.beat || {}).n || 99) - ((b.beat || {}).n || 99); };
            var main = live.filter(function (a) { return a.tier === 'suggested' || a.beat; }).sort(order);
            var extra = live.filter(function (a) { return a.tier !== 'suggested' && !a.beat; });
            var kids = [h('div', { class: 'se-rows' }, main.map(card))];
            if (extra.length) {
                kids.push(h('details', { class: 'se-more', open: main.length && !extra.some(function (a) { return isOpen(a.id); }) ? null : true }, [
                    h('summary', { text: extra.length + (extra.length === 1 ? ' more that sits' : ' more that sit') + ' close to another one' }),
                    h('div', { class: 'se-rows' }, extra.map(card))
                ]));
            }
            resultsEl.appendChild(group('graphic', 'Graphics', live.length, kids));
        }
        if (plays.length) {
            resultsEl.appendChild(group('play', 'Interactive widgets', plays.length, [h('div', { class: 'se-rows' }, plays.map(playCard))]));
        }
        if (sugg.length) {
            resultsEl.appendChild(group('writing', 'Writing suggestions', sugg.length, [h('div', { class: 'se-rows' }, sugg.map(suggestionCard))]));
        }
        if (!live.length && !plays.length) {
            resultsEl.appendChild(h('p', { class: 'se-empty', text: r.skipped_reason || r.interactive_note || 'Nothing was good enough to suggest for this draft. Ask for one below.' }));
        }
        resultsEl.appendChild(composer(r));
        if (gone.length) {
            resultsEl.appendChild(h('button', {
                type: 'button', class: 'se-link se-undismiss', text: 'Show dismissed (' + gone.length + ')',
                onclick: function () { storageSet('se-dismissed-' + state.job, []); render(); }
            }));
        }
        resultsEl.appendChild(h('p', { class: 'se-foot', text: 'Statistics come from the ES stats service and are computed by code, not written by AI. Timelines, quotes and stat lines use only what the article says.' }));
        showTab(state.tab || 'all');
        watchStory();
    }

    // ----- the story -------------------------------------------------------------------------------------------------

    var storyTimer = 0;

    function watchStory() {
        window.clearTimeout(storyTimer);
        var r = state.result;
        if (!r || r.story_state !== 'pending' || state.storyTries > 30) {
            return;
        }
        storyTimer = window.setTimeout(function () {
            var job = state.job;
            state.storyTries = (state.storyTries || 0) + 1;
            request('status', { job_id: job }).then(function (now) {
                if (job !== state.job || state.task || state.polling) {
                    return;
                }
                if (now.status !== 'done' || now.story_state === 'pending') {
                    watchStory();
                    return;
                }
                state.result = now;
                if (state.open && resultsEl.querySelector('.se-editor')) {
                    var old = resultsEl.querySelector('.se-story');
                    var fresh = storyBlock(now, liveAddons(now));
                    if (old && fresh) {
                        old.parentNode.replaceChild(fresh, old);
                    } else if (old) {
                        old.parentNode.removeChild(old);
                    }
                    return;
                }
                render();
            }).catch(function () { watchStory(); });
        }, 3000);
    }

    var STORY_PICKS = ['Start with …', 'Make the verdict sharper', 'Leave out …', 'Add the graphic about …', 'Shorter lines', 'Write it again'];

    function storyAsk(r, label) {
        var msg = h('p', { class: 'se-msg', hidden: true });
        var ta = h('textarea', { rows: '2', class: 'se-input', maxlength: '1200', placeholder: 'e.g. “Start with the Harper comparison” or “Make the verdict less harsh on Fox”' });
        var btn = h('button', {
            type: 'button', class: 'se-btn se-btn-primary', text: label || 'Change the story',
            onclick: function () {
                var text = ta.value.trim();
                runTask('story_ask', { request: text === 'Write it again' ? '' : text }, btn, msg, function () {
                    state.open = 'story';
                    render();
                    showStoryMsg('The story was written again.', 'ok');
                }, ta);
            }
        });
        return h('div', { class: 'se-pane' }, [
            h('div', { class: 'se-chips' }, STORY_PICKS.map(function (p) {
                return h('button', { type: 'button', class: 'se-chip', text: p, onclick: function () { ta.value = starter(p); ta.focus(); } });
            })),
            ta,
            h('div', { class: 'se-actions' }, [btn]),
            msg
        ]);
    }

    function showStoryMsg(text, kind) {
        var m = resultsEl.querySelector('.se-story [data-role="card-msg"]');
        if (m) {
            showMsg(m, text, kind);
        }
    }

    function storyHand(r, live) {
        var st = r.storyline;
        var msg = h('p', { class: 'se-msg', hidden: true });
        var byBeat = {};
        live.forEach(function (a) {
            if (a.beat) {
                byBeat[a.beat.n] = a;
            }
        });
        var rows = st.beats.map(function (b, i) {
            return { id: (byBeat[i + 1] || {}).id || b.id, key: b.id, line: b.line, role: b.role, check: b.check, item: byBeat[i + 1] };
        });
        var claim = h('textarea', { rows: '2', class: 'se-input', maxlength: '140' });
        claim.value = st.claim || '';
        var verdict = h('textarea', { rows: '2', class: 'se-input', maxlength: '130' });
        verdict.value = st.verdict || '';
        var why = h('textarea', { rows: '2', class: 'se-input', maxlength: '220' });
        why.value = st.verdict_sub || '';
        var list = h('div', { class: 'se-steps' });
        var outside = live.filter(function (a) { return !a.beat && a.kind === 'image'; });
        var draw = function () {
            list.innerHTML = '';
            rows.forEach(function (row, i) {
                var ta = h('textarea', { rows: '2', class: 'se-input', maxlength: '220', 'aria-label': 'Line for step ' + (i + 1) });
                ta.value = row.line;
                ta.addEventListener('input', function () { row.line = ta.value; });
                var move = function (d) {
                    return function () {
                        var j = i + d;
                        if (j < 0 || j >= rows.length) {
                            return;
                        }
                        rows.splice(j, 0, rows.splice(i, 1)[0]);
                        draw();
                    };
                };
                list.appendChild(h('div', { class: 'se-step-row' }, [
                    h('span', { class: 'se-step-n', text: String(i + 1) }),
                    row.item && row.item.image ? h('img', { class: 'se-step-thumb', src: row.item.image.url, alt: '', loading: 'lazy' }) : h('span', { class: 'se-step-thumb' }),
                    h('div', { class: 'se-step-words' }, [
                        row.check ? h('p', { class: 'se-msg se-msg-warn', text: 'This graphic changed after the line was written. Check its numbers.' }) : null,
                        ta
                    ]),
                    h('div', { class: 'se-step-tools' }, [
                        h('button', { type: 'button', class: 'se-icon', text: '↑', title: 'Earlier', disabled: i === 0, onclick: move(-1) }),
                        h('button', { type: 'button', class: 'se-icon', text: '↓', title: 'Later', disabled: i === rows.length - 1, onclick: move(1) }),
                        h('button', {
                            type: 'button', class: 'se-icon', text: '×', title: 'Take out of the story', disabled: rows.length <= 2,
                            onclick: function () {
                                outside.push(rows.splice(i, 1)[0].item);
                                outside = outside.filter(Boolean);
                                draw();
                            }
                        })
                    ])
                ]));
            });
            if (outside.length && rows.length < 5) {
                list.appendChild(h('div', { class: 'se-chips se-step-add' }, [h('span', { class: 'se-from-label', text: 'Add to the story' })].concat(outside.map(function (a, k) {
                    return h('button', {
                        type: 'button', class: 'se-chip', text: '+ ' + clip(titleOf(a), 34),
                        onclick: function () {
                            rows.push({ id: a.id, key: a.id, line: a.caption || '', role: 'proof', item: a });
                            outside.splice(k, 1);
                            draw();
                        }
                    });
                }))));
            }
        };
        draw();
        var btn = h('button', {
            type: 'button', class: 'se-btn se-btn-primary', text: 'Save the story',
            onclick: function () {
                var lines = {};
                rows.forEach(function (row) { lines[row.key] = row.line.trim(); });
                btn.disabled = true;
                showMsg(msg, 'Saving…');
                request('story', {
                    job_id: state.job,
                    change: JSON.stringify({ order: rows.map(function (x) { return x.key; }), lines: lines, claim: claim.value.trim(), verdict: verdict.value.trim(), verdict_sub: why.value.trim() })
                }).then(function (out) {
                    state.result = out.result;
                    state.open = 'story';
                    render();
                    showStoryMsg((out.warnings || []).length ? 'Saved. ' + out.warnings.join(' ') : 'Saved.', (out.warnings || []).length ? 'warn' : 'ok');
                }).catch(function (e) {
                    btn.disabled = false;
                    showMsg(msg, e.message, 'error');
                });
            }
        });
        return h('div', { class: 'se-pane' }, [
            h('label', { class: 'se-field' }, [h('span', { text: 'The claim (the cover line). Put *asterisks* around the turn.' }), claim]),
            h('p', { class: 'se-field-title', text: 'The steps, in order: the line said over each graphic' }),
            list,
            h('label', { class: 'se-field' }, [h('span', { text: 'The verdict' }), verdict]),
            h('label', { class: 'se-field' }, [h('span', { text: 'Why, in one sentence' }), why]),
            h('div', { class: 'se-actions' }, [btn]),
            msg
        ]);
    }

    function storyBlock(r, live) {
        var st = r.storyline || {};
        var w = storyWidget(r);
        var pictures = live.filter(function (a) { return a.kind === 'image'; });
        if (!(st.beats || []).length) {
            if (r.story_state === 'pending') {
                return h('section', { class: 'se-story se-story-wait', 'data-addon': 'story' }, [
                    h('p', { class: 'se-story-kicker', text: 'The story' }),
                    h('p', { class: 'se-story-wait-line', text: 'Putting the graphics in story order and writing the line for each…' })
                ]);
            }
            if (pictures.length < 2) {
                return null;
            }
            var wmsg = h('p', { class: 'se-msg', hidden: true, 'data-role': 'card-msg' });
            var make = h('button', {
                type: 'button', class: 'se-btn', text: 'Tell these as one story',
                onclick: function () {
                    runTask('story_ask', { request: '' }, make, wmsg, function () { state.open = null; render(); });
                }
            });
            return h('section', { class: 'se-story se-story-none', 'data-addon': 'story' }, [
                h('p', { class: 'se-story-kicker', text: 'The story' }),
                h('p', { class: 'se-says', text: 'Set the graphics in story order, with a line for each and a Stat story readers tap through.' }),
                h('div', { class: 'se-actions' }, [make]),
                wmsg
            ]);
        }
        var msg = h('p', { class: 'se-msg', hidden: true, 'data-role': 'card-msg' });
        var byBeat = {};
        live.forEach(function (a) {
            if (a.beat) {
                byBeat[a.beat.n] = a;
            }
        });
        var open = isOpen('story');
        var pane = state.pane.story || 'see';
        var inserted = w && !!used[state.job + ':' + w.id];
        var strip = h('ol', { class: 'se-beats' }, st.beats.map(function (b, i) {
            var a = byBeat[i + 1];
            return h('li', { class: 'se-beat' }, [
                h('button', {
                    type: 'button', class: 'se-beat-pic', title: 'Open this graphic', disabled: !a,
                    onclick: function () {
                        if (a) {
                            toggleOpen(a.id, state.pane[a.id] || 'hand');
                        }
                    }
                }, [a && a.image ? h('img', { src: a.image.url, alt: a.alt || '', loading: 'lazy' }) : null]),
                h('p', { class: 'se-beat-role' }, [h('span', { class: 'se-beat-n', text: String(i + 1) }), ROLE_NAMES[b.role] || 'The proof']),
                rich('p', 'se-beat-line', b.line)
            ]);
        }).concat([h('li', { class: 'se-beat se-beat-end' }, [
            h('p', { class: 'se-beat-role', text: 'The verdict' }),
            rich('p', 'se-beat-line se-beat-verdict', st.verdict)
        ])]));
        var tabs = [['see', 'Preview'], ['hand', 'Edit by hand'], ['ask', 'Ask for a change']];
        var body = null;
        if (open) {
            body = h('div', { class: 'se-editor' }, [
                h('div', { class: 'se-switch', role: 'tablist' }, tabs.map(function (t) {
                    return h('button', {
                        type: 'button', class: 'se-switch-tab', role: 'tab', 'aria-selected': String(pane === t[0]), text: t[1],
                        onclick: function () { state.pane.story = t[0]; render(); }
                    });
                })),
                pane === 'see' ? (w ? h('div', { class: 'se-pane se-pane-see' }, [playPreview(w)]) : h('p', { class: 'se-says', text: 'The Stat story widget is switched off.' }))
                    : pane === 'hand' ? storyHand(r, live) : storyAsk(r)
            ]);
        }
        return h('section', { class: 'se-story' + (open ? ' se-open' : '') + (inserted ? ' se-card-used' : ''), 'data-addon': 'story' }, [
            h('div', { class: 'se-story-head' }, [
                h('div', { class: 'se-story-words' }, [
                    h('p', { class: 'se-story-kicker', text: 'The story in ' + st.beats.length + ' graphics' + (st.by_hand ? ' · edited by you' : '') }),
                    rich('p', 'se-story-claim', st.claim)
                ]),
                h('div', { class: 'se-actions' }, [
                    w ? h('button', {
                        type: 'button', class: 'se-btn se-btn-primary', text: inserted ? 'Inserted ✓' : 'Insert Stat story',
                        title: 'One widget that walks the reader through these graphics, piece by piece. Goes at the suggested spot.',
                        onclick: function (ev) { insertPlay(w, 'suggested', ev.target, msg); }
                    }) : null,
                    h('button', { type: 'button', class: 'se-btn', text: open ? 'Close' : 'Preview and edit', onclick: function () { toggleOpen('story'); } }),
                    w ? menu('More', [
                        hasBlockEditor() ? ['Insert after selected block', function (b) { insertPlay(w, 'selected', b, msg); }] : null,
                        ['Copy link for A/B test', function (b) { copyPlayLink(w, b, msg); }, 'A permanent link to this widget, to paste into an A/B test in ES Lab.']
                    ]) : null
                ])
            ]),
            strip,
            msg,
            body
        ]);
    }

    // ----- one graphic, strip or table -------------------------------------------------------------------------------

    function thumb(a) {
        if (a.image) {
            var wide = a.image.width && a.image.height && a.image.width / a.image.height > 1.45;
            return h('img', { class: 'se-thumb-img' + (wide ? ' se-thumb-wide' : ''), src: a.image.url, alt: '', loading: 'lazy' });
        }
        return h('span', { class: 'se-thumb-word', text: 'Table' });
    }

    function tablePreview(a) {
        var marked = a.table.highlight || [];
        return h('div', { class: 'se-table-wrap' }, [
            h('table', { class: 'se-table' }, [
                h('thead', {}, [h('tr', {}, a.table.header.map(function (c) { return h('th', { text: c }); }))]),
                h('tbody', {}, a.table.body.map(function (row, i) {
                    return h('tr', { class: marked[i] ? 'se-row-key' : null }, row.map(function (c) { return h('td', { text: c }); }));
                }))
            ])
        ]);
    }

    function bigPreview(a) {
        var kids = [];
        if (a.kind === 'table' && a.table) {
            kids.push(tablePreview(a));
        }
        if (a.image) {
            kids.push(h('a', { href: a.image.url, target: '_blank', rel: 'noopener', class: 'se-preview', title: 'Open at full size' }, [
                h('img', { src: a.image.url, alt: a.alt || '', loading: 'lazy' })
            ]));
        }
        return h('div', { class: 'se-look' }, kids);
    }

    function savedWord(a, field) {
        var text = a.text || {};
        if (field === 'caption') {
            return typeOf(a) === 'table' ? (text.caption || '') : (a.caption || text.caption || '');
        }
        return field === 'alt' ? (a.alt || text.alt || '') : (text[field] || '');
    }

    // The words and numbers typed into an open editor but not applied yet: they are not in the picture.
    var unsaved = {};

    function needsRedraw(a) {
        return !!unsaved[a.id];
    }

    function savedInputs(a) {
        return { caption: { value: savedWord(a, 'caption') }, alt: { value: savedWord(a, 'alt') } };
    }

    // One editable thing. In a list (bare) it is just the box, named by the column heading above it.
    function handField(f, note, bare) {
        var input;
        if (f.kind === 'flag') {
            input = h('input', { type: 'checkbox' });
            input.checked = !!f.value;
            input.addEventListener('change', note);
            return { el: h('label', { class: 'se-flag', title: f.label }, [input, h('span', { text: f.label })]), path: f.path, get: function () { return input.checked; }, was: !!f.value };
        }
        input = f.long ? h('textarea', { rows: '2', maxlength: String((f.max || 200) + 40) }) : h('input', { type: 'text', maxlength: String((f.max || 60) + 40), inputmode: f.kind === 'number' ? 'decimal' : null });
        input.value = f.value || '';
        input.addEventListener('input', note);
        var cls = (f.long ? ' se-field-long' : '') + (f.kind === 'number' ? ' se-field-num' : '');
        if (bare) {
            input.setAttribute('aria-label', f.label);
            input.setAttribute('placeholder', f.label);
            input.className = 'se-cell' + cls;
            return { el: input, path: f.path, get: function () { return input.value; }, was: f.value || '' };
        }
        return {
            el: h('label', { class: 'se-field' + cls }, [h('span', { text: f.label }), input]),
            path: f.path, get: function () { return input.value; }, was: f.value || ''
        };
    }

    function handList(part, fields, drops, adds, note) {
        var box = h('div', { class: 'se-hand-list' });
        var kept = part.rows.length;
        var extra = 0;
        var addBtn = null;
        var refresh = function () {
            Array.prototype.forEach.call(box.querySelectorAll(':scope > .se-hand-row > .se-icon'), function (b) {
                b.disabled = kept + extra <= part.least;
            });
            if (addBtn) {
                addBtn.hidden = !(part.most && kept + extra < part.most);
            }
        };
        if (part.rows.length) {
            box.appendChild(h('div', { class: 'se-hand-heads', 'aria-hidden': 'true' }, part.rows[0].fields.filter(function (f) { return !f.long; }).map(function (f) {
                return h('span', { class: f.kind === 'number' ? 'se-field-num' : f.kind === 'flag' ? 'se-flag' : null, text: f.kind === 'flag' ? '' : f.label });
            })));
        }
        part.rows.forEach(function (row) {
            var cells = row.fields.map(function (f) {
                var x = handField(f, note, true);
                fields.push(x);
                return x;
            });
            var line = h('div', { class: 'se-hand-row' }, [
                h('div', { class: 'se-hand-cells' }, cells.map(function (x) { return x.el; })),
                h('button', {
                    type: 'button', class: 'se-icon', text: '×', title: 'Take this one out',
                    onclick: function () {
                        (drops[part.list] = drops[part.list] || []).push(row.i);
                        cells.forEach(function (x) { x.gone = true; });
                        line.parentNode.removeChild(line);
                        kept -= 1;
                        note();
                        refresh();
                    }
                })
            ]);
            if (row.inner) {
                line.querySelector('.se-hand-cells').appendChild(h('div', { class: 'se-hand-inner' }, [
                    h('p', { class: 'se-field-title', text: row.inner.title }),
                    handList(row.inner, fields, drops, adds, note)
                ]));
            }
            box.appendChild(line);
        });
        if (part.most && part.rows.length) {
            addBtn = h('button', {
                type: 'button', class: 'se-link se-hand-add', text: '+ Add one',
                onclick: function () {
                    var blank = {};
                    var cells = part.rows[0].fields.map(function (f) {
                        var key = f.path.split('.').pop();
                        var x = handField({ path: '', label: f.label, kind: f.kind, max: f.max, long: f.long, value: f.kind === 'flag' ? false : '' }, note, true);
                        blank[key] = x;
                        return x;
                    });
                    var entry = { cells: blank };
                    (adds[part.list] = adds[part.list] || []).push(entry);
                    var line = h('div', { class: 'se-hand-row se-hand-new' }, [
                        h('div', { class: 'se-hand-cells' }, cells.map(function (x) { return x.el; })),
                        h('button', {
                            type: 'button', class: 'se-icon', text: '×', title: 'Take this one out',
                            onclick: function () {
                                adds[part.list].splice(adds[part.list].indexOf(entry), 1);
                                line.parentNode.removeChild(line);
                                extra -= 1;
                                note();
                                refresh();
                            }
                        })
                    ]);
                    box.insertBefore(line, addBtn);
                    extra += 1;
                    note();
                    refresh();
                }
            });
            box.appendChild(addBtn);
        }
        refresh();
        return box;
    }

    function handTable(t, state2, note) {
        var grid = h('div', { class: 'se-hand-table' });
        var draw = function () {
            grid.innerHTML = '';
            var cell = function (get, set) {
                var input = h('input', { type: 'text', maxlength: '90' });
                input.value = get();
                input.addEventListener('input', function () { set(input.value); note(); });
                return input;
            };
            grid.appendChild(h('div', { class: 'se-hand-trow se-hand-thead' }, state2.header.map(function (c, i) {
                return cell(function () { return state2.header[i]; }, function (v) { state2.header[i] = v; });
            }).concat([h('span', { class: 'se-hand-tend' })])));
            state2.body.forEach(function (row, r) {
                var mark = h('input', { type: 'checkbox', title: 'Mark this row' });
                mark.checked = !!state2.highlight[r];
                mark.addEventListener('change', function () { state2.highlight[r] = mark.checked; note(); });
                grid.appendChild(h('div', { class: 'se-hand-trow' }, state2.header.map(function (c, i) {
                    return cell(function () { return row[i] || ''; }, function (v) { row[i] = v; });
                }).concat([h('span', { class: 'se-hand-tend' }, [mark, h('button', {
                    type: 'button', class: 'se-icon', text: '×', title: 'Take this row out', disabled: state2.body.length <= 2,
                    onclick: function () {
                        state2.body.splice(r, 1);
                        state2.highlight.splice(r, 1);
                        note();
                        draw();
                    }
                })])])));
            });
            if (state2.body.length < (t.most || 14)) {
                grid.appendChild(h('button', {
                    type: 'button', class: 'se-link se-hand-add', text: '+ Add a row',
                    onclick: function () {
                        state2.body.push(state2.header.map(function () { return ''; }));
                        state2.highlight.push(false);
                        note();
                        draw();
                    }
                }));
            }
        };
        draw();
        return grid;
    }

    function handPane(a) {
        var msg = h('p', { class: 'se-msg', hidden: true });
        var fields = [];
        var drops = {};
        var adds = {};
        var table = null;
        var btn = null;
        var note = function () {
            unsaved[a.id] = true;
            if (btn) {
                btn.disabled = false;
            }
        };
        var kids = [];
        (a.edit || []).forEach(function (part) {
            if (part.table) {
                table = { header: part.table.header.slice(), body: part.table.body.map(function (r) { return r.slice(); }), highlight: part.table.highlight.slice() };
                kids.push(h('p', { class: 'se-field-title', text: part.title }));
                kids.push(handTable(part.table, table, note));
                return;
            }
            kids.push(h('p', { class: 'se-field-title', text: part.title }));
            if (part.rows) {
                kids.push(handList(part, fields, drops, adds, note));
            } else {
                kids.push(h('div', { class: 'se-hand-grid' }, part.fields.map(function (f) {
                    var x = handField(f, note);
                    fields.push(x);
                    return x.el;
                })));
            }
        });
        btn = h('button', {
            type: 'button', class: 'se-btn se-btn-primary', text: 'Apply changes', disabled: true,
            onclick: function () {
                var change = { text: {}, set: {}, drop: drops, add: {} };
                fields.forEach(function (x) {
                    if (x.gone || !x.path || x.get() === x.was) {
                        return;
                    }
                    if (x.path.indexOf('text.') === 0) {
                        change.text[x.path.slice(5)] = x.get();
                    } else {
                        change.set[x.path] = x.get();
                    }
                });
                Object.keys(adds).forEach(function (path) {
                    change.add[path] = adds[path].map(function (entry) {
                        var row = {};
                        Object.keys(entry.cells).forEach(function (k) { row[k] = entry.cells[k].get(); });
                        return row;
                    });
                });
                if (table) {
                    change.table = table;
                }
                if (taskBusy(msg)) {
                    return;
                }
                btn.disabled = true;
                showMsg(msg, 'Drawing it again…');
                request('edit', { job_id: state.job, addon_id: a.id, change: JSON.stringify(change) }).then(function (out) {
                    delete unsaved[a.id];
                    state.result = out.result;
                    var id = (out.addon_ids || [])[0] || a.id;
                    state.open = id;
                    state.pane[id] = 'hand';
                    render();
                    showCardMsg(id, (out.notes || []).length ? 'Changed. ' + out.notes.join(' ') : 'Changed. Undo brings back the earlier version.', (out.notes || []).length ? 'warn' : 'ok');
                }).catch(function (e) {
                    btn.disabled = false;
                    showMsg(msg, e.message, 'error');
                });
            }
        });
        if (!kids.length) {
            kids.push(h('p', { class: 'se-says', text: 'This one can only be changed by asking.' }));
        }
        return h('div', { class: 'se-pane se-pane-hand' }, kids.concat([
            h('div', { class: 'se-actions se-pane-foot' }, [btn, h('span', { class: 'se-says', text: 'Every word and number on the ' + typeWord(a) + '. It is drawn again in the same design.' })]),
            msg
        ]));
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
            seasons: ['Go back more seasons', 'Add … for comparison', 'Use a different stat: …'],
            timeline: ['Fewer steps', 'Start earlier in the story', 'Add what comes next', 'Make a different moment the key one: …'],
            voices: ['Shorter parts of each quote', 'Only … and …', 'Add another voice: …', 'Split them by side'],
            statline: ['Compare with the season average', 'Compare with last season', 'Use these numbers: …'],
            claim: ['Use different numbers: …', 'Quote a different line: …', 'Make the verdict more cautious'],
            turning_point: ['Split at a different date: …', 'Show more games before', 'Use a different stat: …'],
            history: ['Use a different stat: …', 'Go back fewer seasons']
        };
        if (a.recipe === 'table' && (a.refs || []).length) {
            return ['Fewer rows', 'Add a row: …', 'Mark the row for …', 'Fewer columns: keep …'];
        }
        return (picks[a.recipe] || []).concat(['Add more detail: …', 'Make it simpler']);
    }

    function askPane(a) {
        var msg = h('p', { class: 'se-msg', hidden: true });
        var ta = h('textarea', {
            rows: '3', class: 'se-input', maxlength: '1200',
            placeholder: 'Say what to change or add, e.g. “Add his career average for comparison” or “Use Weeks 8 to 10”'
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
                        state.open = ids[0];
                        state.pane[ids[0]] = 'ask';
                        render();
                        showCardMsg(ids[0], 'Changed. Undo brings back the earlier version.', 'ok');
                    }
                }, ta);
            }
        });
        return h('div', { class: 'se-pane se-pane-ask' }, [
            h('div', { class: 'se-chips' }, quickPicks(a).map(function (p) {
                return h('button', { type: 'button', class: 'se-chip', text: p, onclick: function () { ta.value = starter(p); ta.focus(); } });
            })),
            ta,
            h('div', { class: 'se-actions se-pane-foot' }, [btn, h('span', { class: 'se-says', text: 'The tool looks up what it needs in our stats and redraws it with the same checks, in about half a minute.' })]),
            msg
        ]);
    }

    function editor(a) {
        var pane = state.pane[a.id] || 'hand';
        var tabs = [['hand', 'Edit by hand'], ['ask', 'Ask for a change']];
        return h('div', { class: 'se-editor' }, [
            bigPreview(a),
            h('div', { class: 'se-edit-side' }, [
                h('div', { class: 'se-switch', role: 'tablist' }, tabs.map(function (t) {
                    return h('button', {
                        type: 'button', class: 'se-switch-tab', role: 'tab', 'aria-selected': String(pane === t[0]), text: t[1],
                        onclick: function () {
                            if (unsaved[a.id] && pane === 'hand' && !window.confirm('You have changes you haven’t applied. Leave them?')) {
                                return;
                            }
                            delete unsaved[a.id];
                            state.pane[a.id] = t[0];
                            render();
                        }
                    });
                })),
                pane === 'hand' ? handPane(a) : askPane(a),
                a.note ? noteLine(a.note) : null,
                a.writer_figures ? h('p', { class: 'se-says', text: 'Uses your own facts or figures. They are not checked against the data, so double-check them.' }) : null,
                a.disputed && a.disputed.length ? disputedLine(a.disputed) : null,
                h('p', { class: 'se-source', text: sourceLine(a) })
            ])
        ]);
    }

    function card(a) {
        var key = state.job + ':' + a.id;
        var inserted = !!used[key];
        var open = isOpen(a.id);
        var type = typeOf(a);
        var msg = h('p', { class: 'se-msg', hidden: true, 'data-role': 'card-msg' });
        var tags = [];
        if (a.beat) {
            tags.push(chip('Story ' + a.beat.n + ' of ' + a.beat.of, 'se-tag-story', ROLE_NAMES[a.beat.role] || ''));
        }
        tags.push(chip(TEMPLATE_LABELS[a.template] || String(a.template || '').replace(/_/g, ' ')));
        if (!a.request && a.spec && a.spec.asked && state.result && state.result.focus) {
            tags.push(chip('From your brief', 'se-tag-you'));
        }
        if (a.by_hand || a.request) {
            tags.push(h('span', { class: 'se-tag se-tag-you', title: a.request ? 'You asked: “' + a.request + '”' : null }, [
                a.by_hand ? 'Edited by hand ' : a.replaces ? 'Changed ' : 'You asked ',
                h('button', {
                    type: 'button', class: 'se-link', text: a.replaces ? 'Undo' : 'Remove',
                    onclick: function (ev) {
                        ev.stopPropagation();
                        undoChange(a, ev.target, msg);
                    }
                })
            ]));
        }
        if (a.writer_figures) {
            tags.push(chip('Your figures', 'se-tag-warn', 'Uses your own facts or figures. They are not checked against the data, so double-check them.'));
        }
        if (a.disputed && a.disputed.length) {
            tags.push(chip('Disputed figure', 'se-tag-warn', 'Uses a figure the data disagrees with. See “Figures to fix”.'));
        }
        // A table goes in as its ES graphic; the plain table stays one click away.
        var branded = type === 'table' && !!a.image;
        var actions = h('div', { class: 'se-actions' }, [
            h('button', {
                type: 'button', class: 'se-btn se-btn-primary', text: inserted ? 'Inserted ✓' : 'Insert',
                title: inserted ? 'Insert it again at the suggested spot' : 'Insert at the suggested spot',
                onclick: function (ev) {
                    if (needsRedraw(a)) {
                        showMsg(msg, 'You have changes you haven’t applied. Press “Apply changes” first.', 'warn');
                        return;
                    }
                    insert(a, savedInputs(a), 'suggested', ev.target, msg, branded);
                }
            }),
            h('button', { type: 'button', class: 'se-btn', text: open ? 'Close' : 'Edit', onclick: function () { toggleOpen(a.id); } }),
            menu('More', [
                hasBlockEditor() ? ['Insert after selected block', function (b) { insert(a, savedInputs(a), 'selected', b, msg, branded); }] : null,
                branded ? ['Insert as a plain table', function (b) { insert(a, savedInputs(a), 'suggested', b, msg); }, 'Editable cells in your site’s own table style, without the ES design.'] : null,
                ['Copy HTML', function (b) { copyHtml(a, b, msg); }],
                a.image ? ['Download PNG', function (b) { downloadPng(a, b, msg); }, 'Save the graphic as a full-size PNG to upload to WordPress yourself.'] : null,
                a.image ? ['Copy link for A/B test', function (b) { copyImageLink(a, savedInputs(a), b, msg); }, 'A permanent, full-quality link to this graphic, to paste into an A/B test in ES Lab. Nothing to download or upload.'] : null,
                ['Dismiss', function () { dismiss(a.id); }]
            ])
        ]);
        return h('article', { class: 'se-card se-card-' + type + (inserted ? ' se-card-used' : '') + (open ? ' se-open' : ''), 'data-addon': a.id }, [
            h('div', { class: 'se-card-row' }, [
                h('button', { type: 'button', class: 'se-thumb', title: open ? 'Close' : 'Open to look and edit', onclick: function () { toggleOpen(a.id); } }, [thumb(a)]),
                h('div', { class: 'se-card-main' }, [
                    h('div', { class: 'se-tags' }, tags.concat([whereChip(a.placement)])),
                    h('p', { class: 'se-card-title', text: titleOf(a) }),
                    a.why ? h('p', { class: 'se-why', text: a.why }) : null,
                    lookedUp(a),
                    actions,
                    msg
                ])
            ]),
            open ? editor(a) : null
        ]);
    }

    // ----- interactive widgets ---------------------------------------------------------------------------------------

    function playAskPane(w) {
        var msg = h('p', { class: 'se-msg', hidden: true });
        var ta = h('textarea', { rows: '2', class: 'se-input', maxlength: '1200', placeholder: 'What should change? e.g. “Ask about the trade instead”' });
        var btn = h('button', {
            type: 'button', class: 'se-btn se-btn-primary', text: 'Make this change',
            onclick: function () {
                var text = ta.value.trim();
                if (!text) {
                    showMsg(msg, 'Say what should change first.', 'warn');
                    return;
                }
                runTask('play_make', { addon_id: w.id, request: text }, btn, msg, function (ids, t) {
                    if (ids.length) {
                        state.open = ids[0];
                        render();
                        showCardMsg(ids[0], t && t.note ? 'Changed. ' + t.note : 'Changed.', 'ok');
                    }
                }, ta);
            }
        });
        return h('div', { class: 'se-pane se-pane-ask' }, [
            h('div', { class: 'se-chips' }, (PLAY_PICKS[w.format] || []).map(function (p) {
                return h('button', { type: 'button', class: 'se-chip', text: p, onclick: function () { ta.value = starter(p); ta.focus(); } });
            })),
            ta,
            h('div', { class: 'se-actions se-pane-foot' }, [btn, h('span', { class: 'se-says', text: 'Interactive widgets are changed by asking. Every quote and number is checked again.' })]),
            msg
        ]);
    }

    function playCard(w) {
        var inserted = !!used[state.job + ':' + w.id];
        var open = isOpen(w.id);
        var msg = h('p', { class: 'se-msg', hidden: true, 'data-role': 'card-msg' });
        var tags = [chip(w.label, null, PLAY_HELP[w.format] || '')];
        if (w.changed) {
            tags.push(h('span', { class: 'se-tag se-tag-you' }, ['Changed ', h('button', {
                type: 'button', class: 'se-link', text: 'Undo', onclick: function (ev) { ev.stopPropagation(); playUndo(w, ev.target, msg); }
            })]));
        }
        return h('article', { class: 'se-card se-card-play' + (inserted ? ' se-card-used' : '') + (open ? ' se-open' : ''), 'data-addon': w.id }, [
            h('div', { class: 'se-card-row' }, [
                h('button', { type: 'button', class: 'se-thumb se-thumb-play', title: open ? 'Close' : 'Open to try it', onclick: function () { toggleOpen(w.id); } }, [
                    h('span', { class: 'se-thumb-word', text: w.label })
                ]),
                h('div', { class: 'se-card-main' }, [
                    h('div', { class: 'se-tags' }, tags.concat([whereChip(w.placement)])),
                    h('p', { class: 'se-card-title', text: w.hook }),
                    h('p', { class: 'se-why', text: w.why || PLAY_HELP[w.format] || '' }),
                    lookedUp(w),
                    h('div', { class: 'se-actions' }, [
                        h('button', {
                            type: 'button', class: 'se-btn se-btn-primary', text: inserted ? 'Inserted ✓' : 'Insert', title: 'Insert at the suggested spot',
                            onclick: function (ev) { insertPlay(w, 'suggested', ev.target, msg); }
                        }),
                        h('button', { type: 'button', class: 'se-btn', text: open ? 'Close' : 'Try and edit', onclick: function () { toggleOpen(w.id); } }),
                        menu('More', [
                            hasBlockEditor() ? ['Insert after selected block', function (b) { insertPlay(w, 'selected', b, msg); }] : null,
                            ['Copy link for A/B test', function (b) { copyPlayLink(w, b, msg); }, 'A permanent link to this widget, to paste into an A/B test in ES Lab.'],
                            ['Dismiss', function () { dismiss(w.id); }]
                        ])
                    ]),
                    msg
                ])
            ]),
            open ? h('div', { class: 'se-editor' }, [
                h('div', { class: 'se-look' }, [playPreview(w)]),
                h('div', { class: 'se-edit-side' }, [h('p', { class: 'se-field-title', text: 'Ask for a change' }), playAskPane(w)])
            ]) : null
        ]);
    }

    // ----- fixes and writing -----------------------------------------------------------------------------------------

    function fixRow(c, ci) {
        var msg = h('p', { class: 'se-msg', hidden: true });
        var fixKey = state.job + ':fix-' + ci;
        return h('article', { class: 'se-card se-card-fix' }, [
            h('p', { class: 'se-quote', text: '“' + c.quote + '”' }),
            h('p', { class: 'se-check-values' }, ['Your draft: ', h('strong', { text: c.article_value }), ' · The data: ', h('strong', { text: c.data_value || '-' })]),
            h('div', { class: 'se-actions' }, [
                c.fix_text ? h('button', {
                    type: 'button', class: 'se-btn se-btn-primary', text: used[fixKey] ? 'Fixed ✓' : 'Replace with “' + c.fix_text + '”',
                    onclick: function (ev) { replaceText(c.quote, c.fix_text, c.block, ev.target, msg, fixKey, 'fix'); }
                }) : null,
                hasBlockEditor() ? h('button', { type: 'button', class: 'se-btn', text: 'Find in the article', onclick: function () { jumpTo(c.quote, c.block); } }) : null
            ]),
            msg
        ]);
    }

    var SUGGEST_LABELS = { add: 'Add a fact', sharpen: 'Sharpen a claim', box: 'Key stats box', recap: 'What happened' };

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
        return h('article', { class: 'se-card se-card-sg' + (done ? ' se-card-used' : ''), 'data-sugg': s.id }, [
            h('div', { class: 'se-tags' }, [
                chip(SUGGEST_LABELS[s.type] || s.label || 'Suggestion'),
                s.anchor ? h('button', {
                    type: 'button', class: 'se-where', title: 'Show this spot in the article',
                    onclick: function () { jumpTo(s.quote || s.anchor, s.block); }
                }, [(s.type === 'sharpen' ? 'In “' : 'After “') + clip(s.anchor, 44) + '”']) : null
            ]),
            s.disputed && s.disputed.length ? disputedLine(s.disputed) : null,
            body,
            s.why ? h('p', { class: 'se-why', text: s.why }) : null,
            h('div', { class: 'se-actions' }, [
                h('button', { type: 'button', class: 'se-btn se-btn-primary', text: done ? 'Done ✓' : primary, onclick: function (ev) { applySuggestion(s, ev.target, msg); } }),
                h('button', { type: 'button', class: 'se-btn', text: 'Copy', onclick: function (ev) { copyText(s.text, ev.target); } }),
                h('button', { type: 'button', class: 'se-link', text: 'Dismiss', onclick: function () { dismiss(s.id); } })
            ]),
            msg
        ]);
    }

    // ----- ask for another one: one box for everything the writer can ask for ---------------------------------------

    var ASK_PICKS = ['A timeline of how it unfolded', 'Who said what', 'Compare … with the rest of the league', '… season by season', 'His career numbers next to this season', 'Before and after …'];

    function composer(r) {
        var msg = h('p', { class: 'se-msg', hidden: true });
        var noPlay = !r.interactives || /sensitive/i.test(r.interactive_note || '');
        var kind = state.makeKind === 'play' && !noPlay ? 'play' : 'graphic';
        var format = '';
        var picked = {};
        var ta = h('textarea', {
            rows: '2', class: 'se-input', maxlength: '1200',
            placeholder: 'Ask for another graphic or widget, e.g. “A timeline of the trade talks” or “Compare him with the league’s top five”'
        });
        var from = sourcePick();
        var drawer = h('div', { class: 'se-drawer', hidden: true });
        var shown = '';
        var lines = (r.lines || []).filter(function (x) { return (x.items || []).length; });
        var paras = r.paragraphs || [];
        var counted = h('span', { class: 'se-says', text: '' });
        var views = {
            ideas: function () {
                return h('div', { class: 'se-chips' }, (kind === 'play' ? PLAY_FORMATS.map(function (f) { return f[1]; }) : ASK_PICKS).map(function (p, i) {
                    return h('button', {
                        type: 'button', class: 'se-chip' + (kind === 'play' && format === PLAY_FORMATS[i][0] ? ' se-chip-on' : ''), text: p,
                        title: kind === 'play' ? PLAY_HELP[PLAY_FORMATS[i][0]] : null,
                        onclick: function () {
                            if (kind === 'play') {
                                format = format === PLAY_FORMATS[i][0] ? '' : PLAY_FORMATS[i][0];
                                open('ideas', true);
                                return;
                            }
                            ta.value = starter(p);
                            ta.focus();
                        }
                    });
                }));
            },
            paras: function () {
                return h('div', { class: 'se-paras' }, paras.map(function (p) {
                    var box = h('input', { type: 'checkbox', id: 'se-para-' + p.i });
                    box.checked = !!picked[p.i];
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
                        var n = Object.keys(picked).length;
                        counted.textContent = n ? n + (n === 1 ? ' paragraph picked' : ' paragraphs picked') : '';
                    });
                    var tags = (p.numbers >= 2 ? [p.numbers + ' numbers'] : []).concat(p.quote ? ['quote'] : []);
                    return h('label', { class: 'se-para', for: 'se-para-' + p.i }, [
                        box,
                        h('span', {}, [p.text + (p.text.length >= 220 ? '…' : ''), tags.length ? h('span', { class: 'se-para-tags', text: tags.join(', ') }) : null])
                    ]);
                }));
            },
            lines: function () {
                return h('div', { class: 'se-lines' }, lines.map(lineRow));
            },
            from: function () {
                return h('div', {}, [from.el, coverage()]);
            }
        };
        var toggles = {};
        var open = function (key, keep) {
            shown = shown === key && !keep ? '' : key;
            drawer.hidden = !shown;
            drawer.innerHTML = '';
            if (shown) {
                drawer.appendChild(views[shown]());
            }
            Object.keys(toggles).forEach(function (k) { toggles[k].setAttribute('aria-pressed', String(k === shown)); });
        };
        var toggle = function (key, label) {
            toggles[key] = h('button', { type: 'button', class: 'se-toggle', 'aria-pressed': 'false', text: label, onclick: function () { open(key); } });
            return toggles[key];
        };
        var kinds = [['graphic', 'Graphic'], ['play', 'Interactive widget']].map(function (k) {
            return h('button', {
                type: 'button', class: 'se-seg', 'aria-pressed': String(kind === k[0]), text: k[1], disabled: k[0] === 'play' && noPlay,
                onclick: function () {
                    kind = state.makeKind = k[0];
                    kinds.forEach(function (b, i) { b.setAttribute('aria-pressed', String((i === 0) === (kind === 'graphic'))); });
                    toggles.ideas.textContent = kind === 'play' ? 'Kinds of widget' : 'Ideas';
                    if (toggles.paras) {
                        toggles.paras.hidden = kind === 'play';
                    }
                    if (toggles.lines) {
                        toggles.lines.hidden = kind === 'play';
                    }
                    open(kind === 'play' ? 'ideas' : '', true);
                }
            });
        });
        var btn = h('button', {
            type: 'button', class: 'se-btn se-btn-primary', text: 'Make it',
            onclick: function () {
                var text = ta.value.trim();
                var ids = Object.keys(picked).map(Number);
                if (kind === 'play') {
                    if (!format && !text) {
                        showMsg(msg, 'Pick a kind of widget or say what you want first.', 'warn');
                        open('ideas', true);
                        return;
                    }
                    runTask('play_make', { format: format, request: text, source: from.get() }, btn, msg, function (made, t) {
                        if (made.length) {
                            state.open = made[0];
                            render();
                            showCardMsg(made[0], t && t.note ? 'Here is the widget you asked for. ' + t.note : 'Here is the widget you asked for.', 'ok');
                        }
                    }, ta);
                    return;
                }
                if (!text && !ids.length) {
                    showMsg(msg, 'Describe the graphic you want first, or pick the paragraphs it should come from.', 'warn');
                    return;
                }
                runTask('more', { request: text, source: from.get(), blocks: JSON.stringify(ids) }, btn, msg, function (made) {
                    if (made.length) {
                        showCardMsg(made[0], ids.length ? 'Made from the paragraphs you picked.' : 'Here is the graphic you asked for.', 'ok');
                    }
                }, ta);
            }
        });
        var box = h('section', { class: 'se-make' }, [
            h('h3', { class: 'se-group-title', text: 'Ask for another one' }),
            ta,
            h('div', { class: 'se-make-row' }, [
                h('div', { class: 'se-segs', role: 'group', 'aria-label': 'What to make' }, kinds),
                h('div', { class: 'se-toggles' }, [
                    toggle('ideas', kind === 'play' ? 'Kinds of widget' : 'Ideas'),
                    paras.length ? toggle('paras', 'Pick paragraphs') : null,
                    lines.length ? toggle('lines', 'Numbers in your article (' + lines.length + ')') : null,
                    toggle('from', 'Where the facts come from')
                ]),
                btn
            ]),
            counted,
            drawer,
            msg
        ]);
        ['paras', 'lines'].forEach(function (k) {
            if (toggles[k]) {
                toggles[k].hidden = kind === 'play';
            }
        });
        return box;
    }

    var PLAY_FORMATS = [
        ['story', 'Slideshow'], ['ask', 'Questions and answers'], ['sides', 'Both sides'], ['call', 'Your call'], ['guess', 'Take a guess'],
        ['compare', 'Side by side'], ['chart', 'Interactive chart'], ['rank', 'Where they rank'], ['pace', 'What it takes']
    ];
    // A graphic or widget built on outside research lists where its facts were looked up, each as a link, so the
    // writer can open the page and check before publishing.
    function lookedUp(item) {
        var seen = {};
        var links = [];
        (item.research || []).forEach(function (set) {
            (set.sources || []).forEach(function (s) {
                if (!s || !s.url || !/^https?:\/\//.test(s.url) || seen[s.url]) {
                    return;
                }
                seen[s.url] = true;
                links.push(h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', text: s.site || s.host || 'source', title: s.title || s.url }));
            });
        });
        if (!links.length) {
            return null;
        }
        var kids = [h('b', { text: 'Looked up at: ' })];
        links.forEach(function (a, i) {
            if (i) {
                kids.push(', ');
            }
            kids.push(a);
        });
        kids.push('. Check it before you publish.');
        return h('p', { class: 'se-src' }, kids);
    }

    var PLAY_HELP = {
        story: 'Readers tap through what happened, step by step.',
        ask: 'Readers open a question and the person’s own words answer.',
        sides: 'Readers pick a topic and see what each side says about it.',
        call: 'Readers make the call themselves, then see the ruling and who agrees.',
        guess: 'Readers guess a number, then see the real one.',
        compare: 'Readers see two players, teams or seasons side by side.',
        chart: 'Readers run a finger along the games or seasons.',
        rank: 'Readers see the whole league and find their own team or player.',
        pace: 'Readers move a slider to see what it takes to get there.',
        quiz: 'Readers answer a few questions and see the facts behind them.',
        ladder: 'Readers reveal a list one row at a time, from the bottom up.'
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
        var key = state.job + ':' + w.id + ':' + (w.version || 1) + ':' + (w.stamp || '');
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

    // A little narrower than the article's text, in the middle of it.
    var WIDGET_WIDTH = 580;

    function playFrame(w, src, high, extra) {
        return '<iframe src="' + esc(src) + '" title="' + esc(w.label + ': ' + w.hook) + '" width="100%" height="' + high + '" loading="lazy"'
            + (extra || '') + ' allow="fullscreen" allowfullscreen style="display:block;width:100%;max-width:' + WIDGET_WIDTH + 'px;height:' + high + 'px;margin:0 auto;border:0"></iframe>';
    }

    function playEmbed(w) {
        if (!S.playUrl) {
            return '';
        }
        var src = S.playUrl + (S.playUrl.indexOf('?') < 0 ? '?' : '&') + 'job=' + encodeURIComponent(state.job) + '&id=' + encodeURIComponent(w.id)
            + (w.version > 1 ? '&v=' + w.version : '');
        return playFrame(w, src, playHeight(w));
    }

    function insertPlay(w, mode, btn, msg) {
        if (!S.playPublish || !S.playUrl) {
            putPlay(w, mode, btn, msg, playEmbed(w));
            return;
        }
        btn.disabled = true;
        showMsg(msg, 'Publishing the widget…');
        request('play_publish', { job_id: state.job, addon_id: w.id }).then(function (r) {
            if (!r.url || r.url.indexOf(S.playUrl.replace(/\/+$/, '') + '/') !== 0) {
                throw new Error('The widget was published at an address that doesn’t match the plugin’s settings.');
            }
            putPlay(w, mode, btn, msg, playFrame(w, r.url, playHeight(r), ' sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"'));
        }).catch(function (e) {
            btn.disabled = false;
            showMsg(msg, e.message, 'error');
        });
    }

    function putPlay(w, mode, btn, msg, code) {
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

    function noteLine(text) {
        return h('p', { class: 'se-badge se-note' }, [h('strong', { text: 'Note: ' }), text]);
    }

    function disputedLine(list) {
        return h('p', { class: 'se-badge se-badge-writer', text: 'Uses a figure the data disagrees with: ' + list.map(function (d) {
            return 'the article says ' + d.article_value + (d.data_value ? ', the data says ' + d.data_value : '');
        }).join('; ') + '. See “Figures to fix”.' });
    }

    function taskBusy(msg) {
        if (state.task) {
            showMsg(msg, 'Another change is still being made. Wait for it to finish.', 'warn');
            return true;
        }
        return false;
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

    function showCardMsg(id, text, kind) {
        var el = resultsEl.querySelector('[data-addon="' + (id === 'WS' ? 'story' : id) + '"]');
        if (!el) {
            return;
        }
        var home = el.closest('.se-group');
        if (home && home.hidden) {
            showTab('all');
        }
        var more = el.closest('details.se-more');
        if (more) {
            more.open = true;
        }
        var m = el.querySelector('[data-role="card-msg"]');
        if (m) {
            showMsg(m, text, kind);
        }
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    function markUsed(a, btn, msg, text) {
        used[state.job + ':' + a.id] = true;
        btn.disabled = false;
        var cardEl = resultsEl.querySelector('[data-addon="' + (a.format === 'walk' ? 'story' : a.id) + '"]');
        if (cardEl) {
            cardEl.classList.add('se-card-used');
            var main = cardEl.querySelector('.se-actions .se-btn-primary');
            if (main) {
                main.textContent = 'Inserted ✓';
            }
            var m = cardEl.querySelector('[data-role="card-msg"]');
            if (m) {
                msg = m;
            }
        }
        showMsg(msg, text, 'ok');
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

    function tableCaption(a, raw) {
        if (raw === ((a.text && a.text.caption) || '')) {
            return a.caption || '';
        }
        var line = [raw, a.notice].filter(Boolean).join(' ');
        return line ? line + ' (' + a.source_line + ')' : a.source_line;
    }

    // The width articles show a picture at. The file keeps its full size, so it stays sharp.
    var GRAPHIC_WIDTH = 550;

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
                        sizeSlug: 'full',
                        align: 'center',
                        width: GRAPHIC_WIDTH + 'px',
                        linkDestination: 'none'
                    }), mode, a);
                } else {
                    var wide = img.width ? Math.min(img.width, GRAPHIC_WIDTH) : 0;
                    var tag = '<img class="aligncenter size-full wp-image-' + img.id + '" src="' + esc(img.url) + '" alt="' + esc(alt) + '"'
                        + (wide ? ' width="' + wide + '" height="' + Math.round(img.height * wide / img.width) + '"' : '') + ' />';
                    classicInsert(caption
                        ? '[caption id="attachment_' + img.id + '" align="aligncenter" width="' + (wide || GRAPHIC_WIDTH) + '"]' + tag + ' ' + esc(caption) + '[/caption]'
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

    // ES Lab reads a widget's height from the end of its link, and a picture's description from its alt text.
    function copyForTest(action, id, btn, msg, code) {
        btn.disabled = true;
        showMsg(msg, 'Making the link…');
        request(action, { job_id: state.job, addon_id: id }).then(function (r) {
            btn.disabled = false;
            copyText(code(r), btn, function () {
                showMsg(msg, 'Copied. Paste it into your A/B test in ES Lab. The link is permanent and always shows this version.', 'ok');
            });
        }).catch(function (e) {
            btn.disabled = false;
            showMsg(msg, e.message, 'error');
        });
    }

    function copyPlayLink(w, btn, msg) {
        copyForTest('play_publish', w.id, btn, msg, function (r) { return r.url + '#h=' + playHeight(r); });
    }

    function copyImageLink(a, inputs, btn, msg) {
        if (needsRedraw(a)) {
            showMsg(msg, 'You have changes that aren’t in the picture yet. Press “Apply changes” first, then copy the link.', 'warn');
            return;
        }
        var alt = (inputs.alt ? inputs.alt.value : savedWord(a, 'alt')).replace(/\s+/g, ' ').trim();
        copyForTest('image_publish', a.id, btn, msg, function (r) {
            return '<img src="' + esc(r.url) + '" width="' + r.width + '" height="' + r.height + '" alt="' + esc(alt) + '">';
        });
    }

    function copyHtml(a, btn, msg) {
        if (a.kind === 'table' || !a.image) {
            copyText(a.html || '', btn, function () { showMsg(msg, 'Copied.', 'ok'); });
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
            var html = (a.html || '').replace(/<img\b([^>]*?)\bsrc="[^"]*"/, function (all, before) {
                return '<img class="wp-image-' + img.id + '"' + (img.width ? ' width="' + img.width + '" height="' + img.height + '"' : '') + before + 'src="' + src + '"';
            });
            copyText(html, btn, function () {
                showMsg(msg, S.copyNote || 'Copied. The image is in the media library.', S.copyNote ? 'warn' : 'ok');
            });
        }).catch(function (e) {
            btn.disabled = false;
            showMsg(msg, e.message, 'error');
        });
    }

    // The top of the panel: one box for the writer's brief (optional) and one button. The service plans the data and
    // designs the whole set from the brief (sent as "focus", the field the service has always read).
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

    function briefCounted() {
        var n = focusEl.value.length;
        briefCount.textContent = n > BRIEF_MAX * 0.8 ? n + ' / ' + BRIEF_MAX : '';
        focusEl.rows = Math.max(2, Math.min(6, focusEl.value.split('\n').length + Math.floor(focusEl.value.length / 90)));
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
    }

    if (!focusEl) {
        focusEl = h('textarea', {
            id: 'se-focus', rows: '2', class: 'se-input se-brief-input', maxlength: String(BRIEF_MAX),
            placeholder: 'Optional, e.g. “Compare Penix and Jones side by side, this season and over their careers.” Empty: the tool chooses.'
        });
    }
    freshBtn = h('button', {
        type: 'button', class: 'se-link', id: 'se-fresh', text: 'Run fresh', hidden: true,
        title: 'Run the article again from scratch with the latest version of the tool. Earlier runs stay available to compare.'
    });
    runsEl = h('span', { class: 'se-runs', hidden: true });
    var head = panel.querySelector('.se-head');
    var top = h('div', { class: 'se-top' }, [
        h('div', { class: 'se-brief' }, [
            h('label', { class: 'se-brief-label', for: 'se-focus' }, ['What should the graphics show?', h('span', { text: 'Optional' })]),
            focusEl,
            h('div', { class: 'se-brief-row' }, [
                h('div', { class: 'se-chips se-brief-ideas' }, BRIEF_IDEAS.map(function (x) {
                    return h('button', { type: 'button', class: 'se-chip', text: '+ ' + x.label, title: x.text, onclick: function () { addIdea(x.text); } });
                })),
                briefCount
            ])
        ]),
        h('div', { class: 'se-go' }, [runBtn, h('div', { class: 'se-go-meta' }, [freshBtn, runsEl])])
    ]);
    if (head && head.parentNode) {
        head.parentNode.insertBefore(top, head);
        head.hidden = true;
    } else {
        panel.insertBefore(top, panel.firstChild);
    }
    runBtn.classList.add('se-btn-primary');
    var focusKey = 'se-focus-' + S.postId;
    if (!focusEl.value) {
        focusEl.value = storageGet(focusKey) || '';
    }
    focusEl.addEventListener('input', function () {
        storageSet(focusKey, focusEl.value);
        briefCounted();
    });
    briefCounted();
    if (state.job) {
        addRun(state.job);
    }

    runBtn.addEventListener('click', function () { start(false); });
    freshBtn.addEventListener('click', function () { start(true); });
    setBusy(false);
    if (state.job) {
        poll();
    }
})();
