// Interactive audio plays: the look. Dark pages, full-bleed pictures with a shade at the top and bottom, a black bubble for the question and
// light speech bubbles for the choices - the look of the ARD's player, drawn with the sizes of the display (vh, not fixed pixels).

export const CSS = `
.ih{position:absolute;inset:0;background:#0a0a0c;color:#fff;font-family:var(--ion-font-family,inherit);overflow:hidden;user-select:none;-webkit-user-select:none}
.ih *{box-sizing:border-box}
.ih [hidden]{display:none!important}
:where(.ih) button{font:inherit;color:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}
.ih-scroll{position:absolute;inset:0;overflow-y:auto;padding:68px max(4%,16px) 28px}
.ih-head{text-align:center;font-weight:800;font-size:clamp(18px,4.4vh,30px);letter-spacing:.01em;margin:0 0 14px}
.ih-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr));gap:14px}
.ih-card{position:relative;display:block;width:100%;aspect-ratio:16/9;border:0;border-radius:18px;overflow:hidden;background:#1b1b20 center/cover no-repeat;text-align:left;padding:0}
.ih-card::after{content:"";position:absolute;inset:0;background:linear-gradient(to top,rgba(10,10,12,.92),rgba(10,10,12,.1) 60%)}
.ih-card b{position:absolute;z-index:1;left:14px;right:14px;bottom:12px;font-size:clamp(15px,3.3vh,20px);line-height:1.2;text-shadow:0 1px 6px #000}
.ih-badge{position:absolute;z-index:1;left:12px;top:12px;background:#fff066;color:#000;font-weight:800;font-size:12px;padding:3px 9px;border-radius:7px}
.ih-lang{position:absolute;z-index:1;right:12px;top:12px;background:rgba(0,0,0,.55);font-size:12px;padding:3px 9px;border-radius:7px}
.ih-note{padding:24px;text-align:center;font-weight:600;font-size:clamp(15px,3vh,19px);opacity:.9}
.ih-credit{margin:18px 0 0;text-align:center;font-size:12px;opacity:.5}
.ih-pill{display:inline-flex;align-items:center;gap:8px;min-height:48px;padding:0 24px;border:0;border-radius:999px;background:#fff;color:#000;font-weight:800;font-size:clamp(15px,3vh,18px)}
.ih-round{display:inline-grid;place-items:center;width:48px;height:48px;border:0;border-radius:50%;background:rgba(255,255,255,.16);color:#fff}
.ih-ghost{min-height:44px;padding:0 16px;border:0;background:none;color:#fff;opacity:.8;font-size:14px;text-decoration:underline}
.ih-cover{position:relative;width:100%;aspect-ratio:16/8;max-height:44vh;border-radius:20px;overflow:hidden;background:#1b1b20 center 20%/cover no-repeat}
.ih-cover::after{content:"";position:absolute;inset:0;background:linear-gradient(to top,#0a0a0c,rgba(10,10,12,.2) 55%)}
.ih-cover img{position:absolute;z-index:1;left:20px;bottom:14px;max-height:56%;max-width:60%;object-fit:contain;filter:drop-shadow(0 2px 8px #000)}
.ih-cover h1{position:absolute;z-index:1;left:20px;right:20px;bottom:14px;margin:0;font-size:clamp(20px,5vh,34px);font-weight:800}
.ih-actions{display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin:16px 0 8px}
.ih-sub{font-weight:700;margin:12px 0 6px;font-size:clamp(14px,3vh,18px)}
.ih-text p{margin:0 0 10px;font-size:clamp(13px,2.8vh,16px);line-height:1.5;opacity:.92}
.ih-meta{font-size:13px;opacity:.7;margin:6px 0}
.ih-stat{font-size:13px;opacity:.85;min-height:18px}

.ih-bg{position:absolute;inset:0;transform-origin:50% 0;background-size:cover;background-repeat:no-repeat;opacity:0;transition:opacity .8s ease}
.ih-bg.on{opacity:1}
.ih-bg.burns{animation:ih-burns 50s linear forwards}
.ih-bg.burns.inv{animation-direction:reverse}
@keyframes ih-burns{from{transform:scale(1)}to{transform:scale(var(--ih-burns,1.12))}}
.ih-shade{position:absolute;inset:0;pointer-events:none;background:linear-gradient(to bottom,rgba(10,10,12,.8),rgba(10,10,12,0) 24%,rgba(10,10,12,0) 55%,rgba(10,10,12,.82))}
.ih-title{position:absolute;left:68px;right:190px;top:12px;margin:0;text-align:center;font-weight:800;font-size:clamp(15px,3.8vh,26px);line-height:1.15;text-shadow:0 1px 8px #000;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.ih-save{position:absolute;right:12px;top:8px;z-index:3;display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 16px;border:0;border-radius:999px;background:rgba(0,0,0,.55);color:#fff;font-weight:700;font-size:clamp(13px,2.6vh,15px)}
.ih-save.done{background:#2e7d4f}
.ih-bells{display:none;position:absolute;left:68px;top:58px;z-index:2;flex-direction:row;align-items:center;gap:6px;opacity:.9;font-weight:700}
.ih-bells.ring{animation:ih-ring .9s ease}
@keyframes ih-ring{0%,100%{transform:rotate(0)}20%{transform:rotate(-18deg)}40%{transform:rotate(16deg)}60%{transform:rotate(-10deg)}80%{transform:rotate(6deg)}}
.ih-stage{position:absolute;left:5%;right:5%;top:20%;bottom:84px;display:flex;flex-direction:column;justify-content:flex-end;gap:clamp(6px,1.5vh,12px);overflow-y:auto}
.ih-q,.ih-c{position:relative;width:fit-content;max-width:88%;padding:clamp(9px,2vh,14px) clamp(20px,2.6vw,32px);border-radius:999px;text-align:center;font-size:clamp(16px,3.9vh,24px);line-height:1.25;animation:ih-in .45s ease both}
.ih-q{align-self:center;background:#000;color:#fff;box-shadow:0 4px 18px rgba(0,0,0,.45)}
.ih-c{border:0;background:#def5ec;color:#0a0a0c;font-weight:500;display:block}
.ih-c:active{background:#c4e8da}
.ih-c.l{align-self:flex-start}
.ih-c.r{align-self:flex-end}
.ih-c.l::after{content:"";position:absolute;left:14px;bottom:-9px;border-width:10px 10px 0 0;border-style:solid;border-color:#def5ec transparent transparent}
.ih-c.r::after{content:"";position:absolute;right:14px;top:-9px;border-width:0 0 10px 10px;border-style:solid;border-color:transparent transparent #def5ec}
.ih-c[disabled]{opacity:.4;pointer-events:none}
.ih-c .ih-hear{position:absolute;left:10px;top:50%;transform:translateY(-50%);width:36px;height:36px;border:0;border-radius:50%;background:#0a0a0c;color:#fff;display:grid;place-items:center}
@keyframes ih-in{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
.ih-bar{position:absolute;left:0;right:0;bottom:0;z-index:3;display:flex;align-items:center;justify-content:space-between;padding:10px 14px}
.ih-bar .ih-round{background:rgba(0,0,0,.6)}
.ih-bar>:nth-child(2){position:absolute;left:50%;bottom:10px;transform:translateX(-50%)}
.ih-right{display:flex;align-items:center;gap:10px}
.ih-vol-level{min-width:48px;text-align:center;font-weight:700;font-size:14px;text-shadow:0 1px 6px #000}
.ih-round[disabled]{opacity:.35}
.ih-bar .on{background:#fff;color:#000}
.ih-center{position:absolute;left:0;right:0;top:50%;transform:translateY(-54%);z-index:2;display:flex;align-items:center;justify-content:center;gap:34px;pointer-events:none;opacity:0;transition:opacity .25s}
.ih-center.on{opacity:1}
.ih-center .ih-round{pointer-events:none;width:60px;height:60px;background:rgba(0,0,0,.45)}
.ih-center.on .ih-round{pointer-events:auto}
.ih-ringbox{position:relative;width:150px;height:150px;display:grid;place-items:center}
.ih-ringbox svg{position:absolute;inset:0;transform:rotate(-90deg)}
.ih-center .ih-big{width:88px;height:88px;background:#fff;color:#000}
.ih-center .ih-big svg{width:36px;height:36px;position:static;transform:none}
.ih-time{position:absolute;left:0;right:0;bottom:-28px;text-align:center;font-size:15px;text-shadow:0 1px 4px #000}
.ih-menu{position:absolute;left:14px;bottom:70px;z-index:4;display:flex;flex-direction:column;gap:6px;padding:8px;border-radius:16px;background:rgba(0,0,0,.82)}
.ih-menu[hidden]{display:none}
.ih-menu-item{display:flex;align-items:center;gap:8px;min-height:44px;padding:0 16px;border:0;border-radius:12px;background:rgba(255,255,255,.14);color:#fff;font:inherit;font-size:16px}
.ih-menu-item.on{background:#fff;color:#000}
.ih-menu-item svg{width:20px;height:20px}
.ih-map{position:absolute;left:0;right:0;top:36%;bottom:0;z-index:2;background:rgba(8,12,14,.88);background-image:radial-gradient(rgba(255,255,255,.16) 1px,transparent 1.200px);background-size:22px 22px}
.ih-map[hidden]{display:none}
.ih-map-scroll{position:absolute;inset:0;overflow:auto;padding:14px 60px 84px;-webkit-overflow-scrolling:touch}
.ih-map-tree{display:flex;flex-direction:column;align-items:center;gap:18px;min-width:max-content;margin:0 auto}
.ih-mrow{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:14px}
.ih-mside{display:flex;gap:10px}
.ih-mside.l{justify-content:flex-end}
.ih-node{position:relative;padding:9px 26px;border-radius:999px;border:2px solid rgba(255,255,255,.42);color:rgba(255,255,255,.62);font-size:15px;white-space:nowrap}
.ih-node.on{background:#fff;border-color:#fff;color:#000}
.ih-mrow+.ih-mrow .ih-node.main::before{content:"";position:absolute;left:50%;top:-20px;height:18px;border-left:2px dashed rgba(255,255,255,.5)}
.ih-zoombox{position:absolute;top:10px;right:12px;display:flex;gap:8px;z-index:1}
.ih-zoom{width:36px;height:36px;border-radius:50%;border:2px solid #fff;background:transparent;color:#fff;font-size:22px;line-height:1}
.ih-subs{position:absolute;left:12%;right:12%;bottom:78px;z-index:2;text-align:center;font-size:clamp(13px,2.9vh,18px);line-height:1.35;pointer-events:none}
.ih-subs span{display:inline-block;padding:6px 14px;border-radius:12px;background:rgba(0,0,0,.66)}
.ih-busy{position:absolute;inset:0;z-index:4;display:grid;place-items:center;background:rgba(10,10,12,.55);font-weight:700;font-size:clamp(15px,3vh,19px)}
.ih-end{position:absolute;inset:0;z-index:5;display:flex;flex-direction:column;align-items:center;padding:70px 6% 20px;overflow-y:auto;background:rgba(10,10,12,.82)}
.ih-end h2{margin:0 0 12px;font-size:clamp(18px,4.2vh,28px);font-weight:800;text-align:center}
.ih-end p{margin:0 0 12px;max-width:760px;font-size:clamp(14px,2.9vh,18px);line-height:1.5;text-align:center}
.ih-end hr{width:60%;border:0;border-top:1px solid rgba(255,255,255,.25);margin:10px 0}
.ih-end .ih-actions{justify-content:center;margin-top:10px;position:sticky;bottom:-20px;width:100%;padding:12px 0 24px;background:linear-gradient(to top,rgba(10,10,12,.95) 70%,transparent)}
.ih-bellrow{display:inline-flex;gap:5px;vertical-align:middle;margin:0 6px}
.ih-toast{position:absolute;left:50%;top:64px;z-index:6;transform:translateX(-50%);padding:8px 18px;border-radius:999px;background:rgba(0,0,0,.8);font-weight:700;font-size:14px}

/* the pages of the list and of a play follow the box's theme (colors, buttons); the pictures are the plays' covers */
.ih-themed{background:var(--km-night,var(--ion-background-color,#121212)) var(--ih-bg-image,none) center/cover no-repeat;color:var(--km-on-bg,var(--ion-text-color,#fff))}
.ih-themed{isolation:isolate}
.ih-themed::before{content:"";position:absolute;inset:0;background:var(--km-overlay,transparent);pointer-events:none}
.ih-themed .ih-scroll{z-index:1}
.ih-scroll::-webkit-scrollbar{width:6px}
.ih-scroll::-webkit-scrollbar-thumb{background:transparent;border-radius:3px;transition:background .3s}
.ih-scroll.ih-scrolling::-webkit-scrollbar-thumb{background:rgba(255,255,255,.3)}
.ih-scroll::-webkit-scrollbar-track{background:transparent}
.ih-shelf{display:flex;overflow-x:auto;overflow-y:hidden;padding:6px 4px 14px;scrollbar-width:none;-webkit-overflow-scrolling:touch}
.ih-shelf::-webkit-scrollbar{display:none}
.ih-tile{flex:0 0 auto;width:calc(var(--ih-d,236px) + 38px);display:flex;flex-direction:column;align-items:center;gap:12px;background:none;border:0;padding:0;color:inherit;font:inherit;-webkit-tap-highlight-color:transparent}
.ih-ring{width:var(--ih-d,236px);height:var(--ih-d,236px);box-sizing:border-box;border-radius:50%;border:var(--ih-ring-w,6px) solid var(--ih-ring-c,#ffb8d2);box-shadow:var(--ih-ring-sh,0 6px 0 rgba(0,0,0,.45));overflow:hidden;background:#222}
.ih-ring img{display:block;width:100%;height:100%;object-fit:cover}
.ih-titlepill{box-sizing:border-box;width:calc(var(--ih-d,236px) - 4px);height:44px;display:flex;align-items:center;justify-content:center;padding:0 12px;border-radius:var(--ih-pill-br,30px);background:var(--ih-pill-bg,#fff4f8);color:var(--ih-pill-c,#3a1a2a);box-shadow:var(--ih-pill-sh,0 4px 0 rgba(0,0,0,.45));font-family:var(--ih-pill-font,inherit);font-size:var(--ih-pill-fs,24px);line-height:1}
.ih-titlepill>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ih-track{margin:6px 8px 0;height:7px;border-radius:4px;background:rgba(0,0,0,.35)}
.ih-thumb{height:100%;border-radius:4px;background:#fff}
.ih-themed .ih-card{aspect-ratio:1;border-radius:var(--ih-radius,14px);background-color:var(--ion-color-step-100,#1b1b20)}
.ih-themed .ih-card::after{background:linear-gradient(to top,rgba(0,0,0,.7),rgba(0,0,0,0) 45%)}
.ih-themed .ih-grid{grid-template-columns:repeat(auto-fill,minmax(min(100%,150px),1fr))}
.ih-themed .ih-card b{font-size:clamp(12px,2.4vh,15px);color:#fff}
.ih-themed .ih-cover{aspect-ratio:1;width:min(40vh,300px);max-height:none;margin:0 auto;border-radius:var(--ih-radius,14px);background-position:center}
.ih-themed .ih-cover::after{display:none}
.ih-themed .ih-pill{background:var(--km-apricot,var(--ion-color-primary,#fff));color:var(--km-ink,var(--ion-color-primary-contrast,#000));box-shadow:0 4px 0 var(--km-apricot-shadow,transparent)}
.ih-themed .ih-pill.ih-soft{background:var(--km-night-3,rgba(127,127,127,.25));color:var(--km-cream,var(--ion-text-color,#fff));box-shadow:none}
.ih-themed .ih-ghost{color:inherit}
.ih-themed .ih-sub,.ih-themed .ih-head{text-align:center}
.ih-themed .ih-pill.ih-ard{min-width:230px;min-height:56px;padding:0 24px 0 28px;justify-content:space-between;gap:28px;border-radius:999px;font-weight:800;font-size:clamp(17px,3.4vh,20px);box-shadow:none}
.ih-themed .ih-pill.ih-ard.main{background:#fff;color:#000}
.ih-themed .ih-pill.ih-ard.soft{background:rgba(255,255,255,.12);color:#fff;border:1px solid rgba(255,255,255,.3);-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px)}
.ih-ard-icon{display:inline-grid;place-items:center}
.ih-themed .ih-actions{justify-content:center}
.ih-themed .ih-text{max-width:760px;margin:0 auto}
.ih-themed .ih-meta,.ih-themed .ih-stat{text-align:center}
/* a wide, low display (the box's 1920 x 480): the cover stands left, the text right of it */
@media (min-aspect-ratio:3/2){
.ih-detail{display:grid;grid-template-columns:auto minmax(0,1fr);column-gap:40px;align-content:start;padding-top:56px!important}
.ih-detail .ih-cover{grid-row:1/span 8;width:min(62vh,300px);margin:0}
.ih-detail>:not(.ih-cover){grid-column:2}
.ih-themed .ih-detail .ih-head,.ih-themed .ih-detail .ih-sub,.ih-themed .ih-detail .ih-meta,.ih-themed .ih-detail .ih-stat{text-align:left}
.ih-themed .ih-detail .ih-actions{justify-content:flex-start}
.ih-themed .ih-detail .ih-text{margin:0;max-width:none}
.ih-themed .ih-detail .ih-text p{font-size:clamp(13px,3.2vh,16px)}
.ih-detail .ih-credit{text-align:left}
}
`
