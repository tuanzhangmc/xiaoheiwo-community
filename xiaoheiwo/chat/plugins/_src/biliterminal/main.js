/* 哔哩终端插件 main */

var BiliTerminal = {
    ctx: null,
    cardId: 'biliterminal-card'
};

function biliTerminalInit(ctx) {
    BiliTerminal.ctx = ctx;
    window.biliTerminalOpen = function(c) {
        if (c) { BiliTerminal.ctx = c; }
        biliTerminalOpenView();
    };
}
window.biliTerminalInit = biliTerminalInit;

// 等待聊天室下发身份票据；超时或未登录则返回 null（伴侣服务会拒绝服务）
var biliTicketWaiter = null;
function biliOnTicket(data) {
    if (!biliTicketWaiter || !data || data.plugin !== 'biliterminal') return;
    var waiter = biliTicketWaiter;
    biliTicketWaiter = null;
    clearTimeout(waiter.timer);
    waiter.resolve(data.success ? data : null);
}
function biliRequestTicket() {
    var wsm = window.WebSocketManager;
    if (!wsm || typeof wsm.send !== 'function' || typeof wsm.on !== 'function') {
        return Promise.resolve(null);
    }
    if (!window.__biliTicketBound) {
        window.__biliTicketBound = true;
        wsm.on('plugin_ticket', biliOnTicket);
    }
    return new Promise(function (resolve) {
        var waiter = { resolve: resolve, timer: null };
        waiter.timer = setTimeout(function () {
            if (biliTicketWaiter === waiter) biliTicketWaiter = null;
            resolve(null);
        }, 3000);
        biliTicketWaiter = waiter;
        wsm.send({ type: 'get_plugin_ticket', data: { plugin: 'biliterminal' } });
    });
}

function biliTerminalOpenView() {
    var ctx = BiliTerminal.ctx;
    if (!ctx) { return; }

    // 跟随聊天室主题
    var theme = 'dark';
    try {
        if (ctx.getTheme) {
            theme = (ctx.getTheme() === 'light') ? 'light' : 'dark';
        }
    } catch (e) {}

    biliRequestTicket().then(function (ticket) {
        var query = '?theme=' + theme;
        if (ticket && ticket.uid && ticket.sig) {
            query += '&bt_uid=' + encodeURIComponent(ticket.uid)
                + '&bt_ts=' + encodeURIComponent(ticket.ts)
                + '&bt_sig=' + encodeURIComponent(ticket.sig);
        }
        // 尺寸/代理路径/健康检查/启动提示均取自 manifest 的 window 与 companion 声明
        ctx.openCompanionView({
            id: BiliTerminal.cardId,
            title: '哔哩终端',
            query: query
        });
    });
}
