// 新版首頁樣式。規則：橘色只給品牌與可操作的東西；紅黃綠只給健康度；其他一律中性色。
export const CSS = `
.hv3 { --line:var(--border); --r:10px; --sf:var(--surface); max-width:1360px; margin:0 auto; padding:20px 32px 80px; font-weight:400; color:var(--text);
  font-size:13px; line-height:1.5; font-variant-numeric:tabular-nums; font-family:'Inter','Noto Sans TC',sans-serif; }
.hv3 button { font:inherit; color:inherit; cursor:pointer; }
.hv3 :is(button,[role=link],input):focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
.hv3 h2 { font-size:15px; font-weight:600; margin:0; }
.hv3 .mut { color:var(--text-mid); } .hv3 .sub { color:var(--text-subtle); }
.hv3 .cut { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; }
.hv3 .pn { background:var(--sf); border:1px solid var(--line); border-radius:var(--r); }
.hv3 .hd { display:flex; align-items:center; gap:10px; min-height:52px; padding:0 18px; }
.hv3 .dot { width:8px; height:8px; border-radius:50%; flex:none; display:inline-block; }
.hv3 .lk { background:none; border:0; padding:4px 0; color:var(--accent-text); }

.hv3 .kp { display:grid; grid-template-columns:1.5fr 1fr 1fr 1fr; margin-bottom:16px; }
.hv3 .kc { background:none; border:0; border-left:1px solid var(--line); text-align:left; padding:14px 18px; min-width:0; position:relative; display:block; vertical-align:top; align-self:stretch; }
.hv3 .kc:first-child { border-left:0; }
.hv3 .kc b { font-size:28px; line-height:1.1; font-weight:600; letter-spacing:-.02em; margin-right:8px; }
.hv3 button.kc:hover { background:var(--surface-raised); }
.hv3 button.kc:first-child, .hv3 .kc:first-child { border-radius:var(--r) 0 0 var(--r); } .hv3 .kc:last-child { border-radius:0 var(--r) var(--r) 0; }
.hv3 .kc[aria-pressed=true] { background:var(--accent-subtle); box-shadow:inset 0 -2px 0 var(--accent); }
.hv3 .kc:disabled { cursor:default; }
.hv3 button.kc { display:flex; flex-direction:column; justify-content:flex-start; } .hv3 .kc>.kl { display:block; }
.hv3 .kx { display:block; margin-top:4px; font-size:12px; }
.hv3 .hb { display:flex; gap:2px; height:6px; margin:10px 0 0; } .hv3 .hb i { border-radius:2px; min-width:4px; }
.hv3 .hl { display:flex; gap:4px; margin:4px -8px -6px; } .hv3 .hl button { display:flex; align-items:center; gap:6px; background:none; border:0; border-radius:6px; padding:3px 8px; font-size:12px; color:var(--text-mid); }
.hv3 .hl button:hover { background:var(--surface-raised); } .hv3 .hl button[aria-pressed=true] { background:var(--accent-subtle); color:var(--text); font-weight:600; }

.hv3 .hero { display:grid; grid-template-columns:minmax(0,1.12fr) minmax(0,1fr); gap:16px; margin-bottom:16px; }
.hv3 .nd { display:flex; flex-direction:column; height:444px; }
.hv3 .nl { overflow-y:auto; overscroll-behavior:contain; border-top:1px solid var(--line); flex:1; }
.hv3 .nr { display:grid; grid-template-columns:4px minmax(0,1fr) auto; gap:0 14px; align-items:center; width:100%; text-align:left; background:none; border:0; border-bottom:1px solid var(--line); padding:10px 18px 10px 0; }
.hv3 .nr:hover { background:var(--surface-raised); } .hv3 .nr>i { align-self:stretch; margin:-10px 0; }
.hv3 .nr strong { font-weight:600; font-size:14px; }
.hv3 .nh { padding:12px 18px 8px; font-size:12px; color:var(--text-mid); border-bottom:1px solid var(--line); background:var(--surface-raised); }
.hv3 .chip { font-size:12px; border-radius:5px; padding:2px 8px; white-space:nowrap; font-weight:500; }

.hv3 .gl { position:relative; height:444px; display:grid; grid-template-columns:minmax(0,1fr) 196px; }
.hv3 .gb { position:relative; }
.hv3 .rg { align-self:center; padding:8px; z-index:2; max-height:444px; overflow-y:auto; }
.hv3 .rr { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:4px 8px; width:100%; background:none; border:0; border-radius:7px; padding:7px 10px; text-align:left; }
.hv3 .rr:hover,.hv3 .rr[data-hot=true] { background:var(--surface-raised); } .hv3 .rr[aria-pressed=true] { background:var(--accent-subtle); box-shadow:inset 0 0 0 1px var(--accent-border); }
.hv3 .rr .hb { grid-column:1/-1; margin:0; height:4px; }
.hv3 .tip { position:absolute; left:8px; bottom:8px; width:250px; padding:12px 14px; z-index:3; pointer-events:none; box-shadow:0 8px 28px rgba(0,0,0,.14); }
.hv3 .tip div { display:flex; align-items:center; gap:8px; margin-top:6px; font-size:12px; }
.hv3-tag { position:absolute; left:0; top:0; visibility:hidden; height:24px; display:inline-flex; align-items:center; gap:6px; padding:0 8px; border-radius:6px; white-space:nowrap;
  background:var(--surface); border:1px solid var(--border-mid) !important; font-size:12px !important; color:var(--text); }
.hv3-tag b { font-weight:600; } .hv3-tag:hover,.hv3-tag[data-hot=true] { border-color:var(--accent) !important; z-index:2; }
.hv3-tag[data-on=true] { background:var(--accent); border-color:var(--accent) !important; color:#1A0F05; z-index:2; }
.hv3-pulse { position:absolute; left:-5px; top:-5px; width:10px; height:10px; pointer-events:none; }
.hv3-pulse::after { content:""; position:absolute; inset:0; border-radius:50%; border:2px solid #E5484D; animation:hv3p 2.4s ease-out infinite; }
@keyframes hv3p { from { transform:scale(.8); opacity:.9 } to { transform:scale(3.4); opacity:0 } }

.hv3 .tl { margin-bottom:28px; overflow:hidden; }
.hv3 .tg { display:grid; grid-template-columns:232px minmax(0,1fr); }
.hv3 .tr { border-top:1px solid var(--line); width:100%; background:none; border-width:1px 0 0; padding:0; text-align:left; height:36px; align-items:center; }
.hv3 .tr:hover { background:var(--surface-raised); }
.hv3 .tk { position:relative; height:100%; margin-right:64px; }
.hv3 .tk>* { position:absolute; }
.hv3 .wk { top:0; bottom:0; width:1px; background:var(--line); } .hv3 .we { top:0; bottom:0; background:var(--text); opacity:.035; }
.hv3 .bar { top:50%; height:2px; margin-top:-1px; background:var(--border-mid); }
.hv3 .dl { top:50%; width:9px; height:9px; margin:-4.5px 0 0 -4.5px; border-radius:50%; background:var(--sf); border:2px solid var(--text-subtle); }
.hv3 .dl.late { border-color:#E5484D; background:#E5484D; }
.hv3 .go { top:50%; width:11px; height:11px; margin:-5.5px 0 0 -5.5px; transform:rotate(45deg); border-radius:2px; }
.hv3 .gt { top:50%; transform:translateY(-50%); margin-left:14px; font-size:12px; white-space:nowrap; }

.hv3 .tb { position:sticky; top:var(--hv3-top,0px); z-index:20; display:flex; align-items:center; gap:10px; flex-wrap:wrap; padding:10px 12px; margin-bottom:14px; }
.hv3 .sg { display:inline-flex; background:var(--surface-raised); border:1px solid var(--line); border-radius:8px; padding:2px; } .hv3 .sg button { background:none; border:0; border-radius:6px; padding:4px 12px; color:var(--text-mid); font-size:12px; }
.hv3 .sg button[aria-pressed=true] { background:var(--sf); color:var(--text); font-weight:600; box-shadow:0 0 0 1px var(--line); }
.hv3 .gp { grid-column:1/-1; font-size:13px; font-weight:600; color:var(--text-canvas); margin-top:6px; }
.hv3 .cg { display:grid; grid-template-columns:repeat(auto-fill,minmax(min(360px,100%),1fr)); gap:14px; }
.hv3 .cd { position:relative; display:flex; flex-direction:column; padding:16px 18px 14px; cursor:pointer; transition:border-color .15s, box-shadow .15s, transform .15s; }
.hv3 .cd:hover { border-color:var(--accent-border); box-shadow:0 8px 24px rgba(20,16,10,.09); transform:translateY(-2px); }
.hv3 .cd .ti { font-size:15px; font-weight:600; }
.hv3 .cd .rm { position:absolute; right:10px; bottom:9px; background:var(--sf); border:1px solid var(--line); border-radius:6px; padding:4px 6px; opacity:0; line-height:0; color:var(--text-subtle); }
.hv3 .cd:hover .rm,.hv3 .cd .rm:focus-visible { opacity:1; } .hv3 .rm:hover { color:var(--red) !important; border-color:var(--red) !important; } @media (hover:none) { .hv3 .cd .rm { opacity:1; } }
.hv3 .dt { display:grid; grid-template-columns:1fr 1fr; gap:12px; margin:12px 0; padding:10px 0; border-block:1px solid var(--line); } .hv3 .dt span { display:block; font-size:12px; }
.hv3 .pg { display:flex; gap:3px; height:6px; flex:1; } .hv3 .pg i { background:var(--border); border-radius:2px; overflow:hidden; min-width:6px; } .hv3 .pg u { display:block; height:100%; background:var(--text-mid); }
.hv3 .pg.full u { background:#30A46C; }
.hv3 table { width:100%; border-collapse:collapse; } .hv3 th { text-align:left; font-weight:500; font-size:12px; color:var(--text-mid); padding:0; border-bottom:1px solid var(--line); white-space:nowrap; }
.hv3 th button,.hv3 th span { display:block; background:none; border:0; padding:10px 14px; width:100%; text-align:left; } .hv3 th[aria-sort] { color:var(--text); font-weight:600; }
.hv3 td { padding:9px 14px; border-bottom:1px solid var(--line); vertical-align:middle; } .hv3 tr.go2 { cursor:pointer; } .hv3 tr.go2:hover td { background:var(--surface-raised); }
@media (max-width:1080px) { .hv3 .hero { grid-template-columns:minmax(0,1fr); } .hv3 .nd { height:auto; max-height:444px; } }
@media (max-width:760px) {
  .hv3 { padding:14px 14px 72px; } .hv3 .kp { grid-template-columns:repeat(3,minmax(0,1fr)); } .hv3 .kc { padding:12px; } .hv3 .kc:first-child { grid-column:1/-1; border-bottom:1px solid var(--line); border-radius:var(--r) var(--r) 0 0; }
  .hv3 .kc:nth-child(2) { border-left:0; border-radius:0 0 0 var(--r); } .hv3 .kc:last-child { border-radius:0 0 var(--r); } .hv3 .kc b { display:block; font-size:24px; } .hv3 .smx { display:none; }
  .hv3 .gl { height:auto; grid-template-columns:minmax(0,1fr); } .hv3 .gb { height:320px; } .hv3 .rg { display:grid; grid-template-columns:1fr 1fr; max-height:none; } .hv3 .tip { display:none; }
  .hv3 .nr { gap:0 10px; } .hv3 .tg { grid-template-columns:104px minmax(0,1fr); } .hv3 .tk { margin-right:84px; } .hv3 .tb { position:static; }
}
@media (prefers-reduced-motion:reduce) { .hv3 *,.hv3-pulse::after { animation:none !important; transition:none !important; } }
`;
