/* 小黑窝 · 主站内容渲染层 */
(function () {
    'use strict';

    var DEFAULT_SECTION_ICON = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align: middle; margin-right: 8px;"><rect x="2" y="7" width="20" height="15" rx="2" ry="2"></rect><polyline points="17 2 12 7 7 2"></polyline></svg>';
    var DEFAULT_HIGHLIGHT_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>';
    var DEFAULT_CARD_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>';
    var PERSON_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>';
    var HEART_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>';
    var BILI_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22.54 6.42a2.78 2.78 0 0 0-1.94-2C18.88 4 12 4 12 4s-6.88 0-8.6.46a2.78 2.78 0 0 0-1.94 2A29 29 0 0 0 1 11.75a29 29 0 0 0 .46 5.33A2.78 2.78 0 0 0 3.4 19c1.72.46 8.6.46 8.6.46s6.88 0 8.6-.46a2.78 2.78 0 0 0 1.94-2 29 29 0 0 0 .46-5.33 29 29 0 0 0-.46-5.33z"></path><polygon points="9.75 15.02 15.5 11.75 9.75 8.48 9.75 15.02"></polygon></svg>';
    var DOUYIN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 3v11.5a4.5 4.5 0 1 1-3-4.24"></path><path d="M15 3c.6 2.4 2.2 4 4.8 4.3"></path></svg>';

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function attr(s) { return esc(s); }

    // 从 B 站主页链接里取 mid，用来抓头像
    function biliMid(link) {
        var m = String(link || '').match(/space\.bilibili\.com\/(\d+)/i);
        return m ? m[1] : '';
    }

    var biliAvatarMemo = {};

    function hydrateBiliAvatars(root) {
        if (!root) return;
        Array.prototype.forEach.call(root.querySelectorAll('[data-bili-mid]'), function (el) {
            var mid = el.getAttribute('data-bili-mid');
            if (!mid) return;
            function show(url) {
                if (!url) return;
                var img = new Image();
                img.alt = '';
                img.referrerPolicy = 'no-referrer';
                img.onload = function () { el.innerHTML = ''; el.appendChild(img); };
                img.onerror = function () { el.innerHTML = PERSON_ICON; };
                img.src = url;
            }
            if (biliAvatarMemo[mid] !== undefined) return show(biliAvatarMemo[mid]);
            fetch('/api/yaoLing/bili/avatar?mid=' + encodeURIComponent(mid))
                .then(function (r) { return r.json(); })
                .then(function (d) {
                    biliAvatarMemo[mid] = (d && d.success && d.avatar) ? d.avatar : '';
                    show(biliAvatarMemo[mid]);
                })
                .catch(function () { });
        });
    }

    function renderHome(c) {
        var h = c.home || {};
        var title = document.querySelector('.header .title');
        var sub = document.querySelector('.header .subtitle');
        var desc = document.querySelector('.content .description');
        if (title && h.title) title.textContent = h.title;
        if (sub && h.subtitle) sub.textContent = h.subtitle;
        if (desc && h.descriptionHtml) desc.innerHTML = h.descriptionHtml;
    }

    function cardHtml(card) {
        if (card.type === 'team') {
            return '<div class="info-card dev-list-card">'
                + '<div class="dev-list-header" onclick="showTeamList(\'dev\')">'
                + '<h3 class="dev-list-title">' + (card.iconSvg || DEFAULT_CARD_ICON) + esc(card.title) + '</h3>'
                + '<span class="dev-list-arrow"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18l6-6-6-6"></path></svg></span>'
                + '</div></div>';
        }
        var body;
        if (card.copyValue) {
            body = '<p onclick="copyToClipboard(this.dataset.copy, this)" data-copy="' + attr(card.copyValue) + '" style="cursor: pointer; user-select: none;">'
                + (card.textHtml || esc(card.copyValue)) + '</p>';
        } else if (card.href) {
            body = '<p><a href="' + attr(card.href) + '"' + (card.target ? ' target="' + attr(card.target) + '"' : '') + '>' + (card.textHtml || esc(card.linkText || card.href)) + '</a></p>';
        } else {
            body = '<p>' + (card.textHtml || '') + '</p>';
        }
        return '<div class="info-card"><h3>' + (card.iconSvg || DEFAULT_CARD_ICON) + esc(card.title) + '</h3>' + body + '</div>';
    }

    function sponsorBlockHtml(b) {
        if (b.type === 'image') {
            return '<img src="' + attr(b.src) + '" alt="' + attr(b.alt || '') + '" style="max-width:100%;max-height:42vh;width:auto;height:auto;border-radius:12px;margin:12px auto;display:block;object-fit:contain;">';
        }
        return '<p class="' + attr(b.className || '') + '">' + (b.html || '') + '</p>';
    }

    function renderAbout(c) {
        var a = c.about || {};
        var sections = document.querySelectorAll('.about-container > .about-section');
        var siteSec = sections[0];
        var authorSec = sections[1];
        if (siteSec && a.site) {
            siteSec.innerHTML = '<h2>' + esc(a.site.title) + '</h2>'
                + (a.site.paragraphs || []).map(function (p) { return '<p>' + p + '</p>'; }).join('');
        }
        if (authorSec && a.author) {
            var au = a.author;
            authorSec.innerHTML = '<h2>' + esc(au.title) + '</h2>'
                + '<p>' + esc(au.intro) + '</p>'
                + '<div class="author-info">' + (au.cards || []).map(cardHtml).join('') + '</div>'
                + '<div class="interests">' + (au.interests || []).map(function (t) { return '<span class="interest-tag">' + esc(t) + '</span>'; }).join('') + '</div>'
                + '<button class="sponsor-btn" onclick="showSponsor()">' + HEART_ICON + '<span>' + esc(au.sponsorButton || '赞赏作者') + '</span></button>';
        }
        var teamBody = document.querySelector('#teamModal .dev-modal-body');
        if (teamBody && a.author && Array.isArray(a.author.team)) {
            var groups = [];
            var order = [];
            a.author.team.forEach(function (p) {
                if (order.indexOf(p.group) === -1) { order.push(p.group); groups.push({ group: p.group, items: [] }); }
                groups[order.indexOf(p.group)].items.push(p);
            });
            teamBody.innerHTML = groups.map(function (g) {
                return '<div class="team-section">'
                    + '<div class="contrib-group-title"><span class="contrib-group-dot"></span>' + esc(g.group) + '</div>'
                    + g.items.map(function (p) {
                        var roles = [];
                        if (p.role) roles.push(p.role);
                        if (Array.isArray(p.tags)) {
                            p.tags.forEach(function (t) { if (t) roles.push(t); });
                        }
                        return '<div class="dev-list-item">'
                            + (p.avatar
                                ? '<div class="dev-list-avatar"><img src="' + attr(p.avatar) + '" alt="' + attr(p.name) + '"></div>'
                                : '<div class="dev-list-avatar" data-bili-mid="' + biliMid(p.link) + '">' + PERSON_ICON + '</div>')
                            + '<div class="dev-list-info">'
                            + '<div class="dev-list-name-row"><span class="dev-name">' + esc(p.name) + '</span>'
                            + roles.map(function (r) { return '<span class="dev-role">' + esc(r) + '</span>'; }).join('')
                            + '</div>'
                            + (p.desc ? '<span class="contrib-desc">' + esc(p.desc) + '</span>' : '')
                            + (p.link ? '<a class="dev-link" href="' + attr(p.link) + '" target="_blank" rel="noopener">'
                                + (p.linkType === 'douyin' ? DOUYIN_ICON + esc(p.linkText || '抖音主页') : BILI_ICON + esc(p.linkText || 'B站主页'))
                                + '</a>' : '')
                            + '</div></div>';
                    }).join('')
                    + '</div>';
            }).join('');
            hydrateBiliAvatars(teamBody);
        }
        var sponsorInfo = document.querySelector('#sponsorModal .sponsor-info');
        if (sponsorInfo && a.author && Array.isArray(a.author.sponsorBlocks)) {
            sponsorInfo.querySelectorAll('p').forEach(function (p) { p.remove(); });
            var closeBtn = sponsorInfo.querySelector('.close-sponsor');
            var wrap = document.createElement('div');
            wrap.innerHTML = a.author.sponsorBlocks.map(sponsorBlockHtml).join('');
            while (wrap.firstChild) sponsorInfo.insertBefore(wrap.firstChild, closeBtn);
        }
    }

    function renderCharacters(c) {
        var d = c.characters || {};
        var grid = document.querySelector('.characters-grid');
        if (!grid || !Array.isArray(d.items)) return;
        grid.innerHTML = d.items.map(function (it) {
            return '<div class="character-card">'
                + '<div class="character-avatar">' + (it.avatar ? '<img src="' + attr(it.avatar) + '" alt="' + attr(it.name) + '" style="width: 100px; height: 100px; border-radius: 50%;">' : '') + '</div>'
                + '<h3 class="character-name">' + esc(it.name) + '</h3>'
                + '<p class="character-role">' + esc(it.role) + '</p>'
                + '<p class="character-description">' + (it.descriptionHtml || '') + '</p>'
                + '<div class="character-abilities">' + (it.abilities || []).map(function (t) { return '<span class="ability-tag">' + esc(t) + '</span>'; }).join('') + '</div>'
                + '</div>';
        }).join('');
    }

    function renderStory(c) {
        var d = c.story || {};
        var title = document.querySelector('.page-title');
        if (title && d.title) title.textContent = d.title;
        var container = document.querySelector('.container');
        if (!container || !Array.isArray(d.sections)) return;
        container.querySelectorAll('.story-section').forEach(function (e) { e.remove(); });
        var html = d.sections.map(function (sec) {
            return '<div class="story-section"><h2 class="section-title">' + esc(sec.title) + '</h2><div class="story-timeline">'
                + (sec.items || []).map(function (it, i) {
                    return '<div class="story-item"><div class="story-content">'
                        + '<div class="story-number">' + (i + 1) + '</div><div class="story-icon"></div>'
                        + '<h3 class="story-title">' + esc(it.title) + '</h3>'
                        + '<p class="story-text">' + (it.textHtml || '') + '</p>'
                        + '</div></div>';
                }).join('')
                + '</div></div>';
        }).join('');
        title.insertAdjacentHTML('afterend', html);
    }

    function renderSeries(c) {
        var d = c.series || {};
        var title = document.querySelector('.page-title');
        if (title && d.title) title.textContent = d.title;
        var container = document.querySelector('.container');
        if (!container || !Array.isArray(d.sections)) return;
        container.querySelectorAll('.series-section').forEach(function (e) { e.remove(); });
        var html = d.sections.map(function (sec) {
            return '<div class="series-section"><h2 class="section-title">' + (sec.iconSvg || DEFAULT_SECTION_ICON) + esc(sec.title) + '</h2>'
                + (sec.items || []).map(function (it) {
                    return '<div class="series-card">'
                        + '<div class="series-header"><h3 class="series-title">' + esc(it.title) + '</h3><span class="series-badge">' + esc(it.badge) + '</span></div>'
                        + '<div class="series-info">' + (it.info || []).map(function (i) { return '<div class="info-item"><div class="info-label">' + esc(i.label) + '</div><div class="info-value">' + esc(i.value) + '</div></div>'; }).join('') + '</div>'
                        + '<p class="series-description">' + (it.descriptionHtml || '') + '</p>'
                        + '<div class="series-highlights">' + (it.highlights || []).map(function (h) {
                            return '<div class="highlight-item"><span class="highlight-icon">' + (h.iconSvg || DEFAULT_HIGHLIGHT_ICON) + '</span><span class="highlight-text">' + esc(h.text) + '</span></div>';
                        }).join('') + '</div>'
                        + '</div>';
                }).join('')
                + '</div>';
        }).join('');
        title.insertAdjacentHTML('afterend', html);
    }

    function init() {
        var page = document.body.getAttribute('data-page');
        if (!page) return;
        fetch('/api/yaoLing/site/content', { credentials: 'include', cache: 'no-store' })
            .then(function (r) { return r.json(); })
            .then(function (res) {
                if (!res || !res.success || !res.content) return;
                var c = res.content;
                if (page === 'home') renderHome(c);
                else if (page === 'about') renderAbout(c);
                else if (page === 'characters') renderCharacters(c);
                else if (page === 'story') renderStory(c);
                else if (page === 'series') renderSeries(c);
            })
            .catch(function (e) { console.warn('[SiteContent] 加载失败', e); });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
