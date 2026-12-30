/* ATP ENGINE app */
(function(){
"use strict";
var D = window.ATP_DATA;
var LS_KEY = "atp-engine-v1";

var state = {
  tab:"circuit",
  phase:"glycolysis",
  resolution:"standard",
  fuel:"glucose",
  preset:"rest",
  anim: !(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches),
  fuelMix:35, load:15,
  cofactors:{Mg:true,B1:true,B2:true,B3:true,B5:true,Fe:true,CoQ10:true,aLA:true},
  quiz:{index:0, answers:[], finished:false, best:null, plays:0}
};
try{
  var saved = JSON.parse(localStorage.getItem(LS_KEY) || "null");
  if(saved){
    if(saved.resolution) state.resolution = saved.resolution;
    if(saved.fuel) state.fuel = saved.fuel;
    if(saved.preset) state.preset = saved.preset;
    if(saved.phase) state.phase = saved.phase;
    if(typeof saved.anim === "boolean") state.anim = saved.anim;
    if(typeof saved.fuelMix === "number") state.fuelMix = saved.fuelMix;
    if(typeof saved.load === "number") state.load = saved.load;
    if(saved.cofactors) for(var k in state.cofactors) if(k in saved.cofactors) state.cofactors[k] = !!saved.cofactors[k];
    if(saved.quiz) state.quiz = Object.assign(state.quiz, saved.quiz);
  }
}catch(e){}
function save(){
  try{ localStorage.setItem(LS_KEY, JSON.stringify({
    resolution:state.resolution, fuel:state.fuel, preset:state.preset,
    phase:state.phase, cofactors:state.cofactors, quiz:state.quiz,
    anim:state.anim, fuelMix:state.fuelMix, load:state.load
  })); }catch(e){}
}

function $(id){ return document.getElementById(id); }
function esc(s){ return String(s).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];}); }
function cofactorById(id){ return D.cofactors.filter(function(c){return c.id===id;})[0]; }
function stepById(id){ return D.steps.filter(function(s){return s.id===id;})[0]; }
function phaseById(id){ return D.phases.filter(function(p){return p.id===id;})[0]; }
function stepsOf(phase){ return D.steps.filter(function(s){return s.phase===phase;}); }
function isOff(id){ return id in state.cofactors && !state.cofactors[id]; }
function stepBottleneck(step){ return step.cofactors.some(isOff); }

/* ---------- Simulation ---------- */
function stepCapacity(step){
  var off = step.cofactors.filter(isOff);
  if(!off.length) return 1;
  return Math.pow(0.22, off.length);
}
function phaseCapacity(phase){
  return Math.min.apply(null, stepsOf(phase).map(stepCapacity));
}
function simulate(){
  var glyCap = phaseCapacity("glycolysis");
  var pdhCap = phaseCapacity("pdh");
  var tcaCap = phaseCapacity("tca");
  /* ETC: complex II is partial, others critical */
  var etcSteps = stepsOf("etc");
  var etcCap = 1;
  etcSteps.forEach(function(s){
    var c = stepCapacity(s);
    if(s.id==="e2") c = 1 - (1-c)*0.35;
    etcCap = Math.min(etcCap, c);
  });
  var glyFlux = glyCap;
  var pdhFlux = Math.min(glyFlux, pdhCap);
  var tcaFluxRaw = Math.min(pdhFlux, tcaCap);
  var feedback = 0.3 + 0.7*etcCap; /* ETC stall backs up TCA/PDH */
  var tcaFlux = tcaFluxRaw * feedback;
  var pdhEff = pdhFlux * (0.45 + 0.55*etcCap);
  /* Maximum 32 assumes malate-aspartate shuttle for cytosolic NADH.
     With glycerol-phosphate shuttle the textbook total is about 30. */
  var atp = 2*glyFlux
          + 5*Math.min(glyFlux, etcCap)      /* cytosolic NADH: 2 x 2.5 */
          + 5*Math.min(pdhEff, etcCap)       /* PDH NADH: 2 x 2.5 */
          + 2*tcaFlux                        /* GTP/ATP: 2 turns */
          + 15*Math.min(tcaFlux, etcCap)     /* TCA NADH: 6 x 2.5 */
          + 3*Math.min(tcaFlux, etcCap);     /* FADH2-equivalent: 2 x 1.5 */
  atp = Math.max(0, Math.min(32, atp));
  var lactate = 5 + Math.max(0, glyFlux - pdhFlux)*85 + (1-etcCap)*32*glyFlux;
  if(glyFlux < 0.4) lactate = Math.min(lactate, 30);
  lactate = Math.max(0, Math.min(100, lactate));
  var ros = 8 + (1-etcCap)*62;
  if(isOff("CoQ10")) ros += 14;
  if(isOff("Fe")) ros += 10;
  if(isOff("B2")) ros += 6;
  ros = Math.max(0, Math.min(100, ros));
  return {atp:atp, eff:atp/32*100, lactate:lactate, ros:ros,
          glyFlux:glyFlux, pdhFlux:pdhFlux, tcaFlux:tcaFlux, etcCap:etcCap};
}
function riskLabel(v){ return v<30 ? "LOW" : v<60 ? "MID" : "HIGH"; }

var lastSim = null;
function renderMeter(){
  var sim = simulate();
  lastSim = sim;
  $("meterAtp").textContent = String(Math.round(sim.atp));
  var eff = $("meterEff");
  eff.textContent = Math.round(sim.eff) + "%";
  eff.classList.toggle("warn", sim.eff < 70);
  var lit = Math.round(sim.eff/100*20);
  var html = "";
  for(var i=0;i<20;i++){
    var cls = i<lit ? (sim.eff<70 ? "on hot" : "on") : "";
    html += '<i class="'+cls+'"></i>';
  }
  $("segmentBar").innerHTML = html;
  [["lactateFill","lactateValue",sim.lactate],["rosFill","rosValue",sim.ros]].forEach(function(r){
    var fill = $(r[0]), val = $(r[1]);
    fill.style.width = Math.round(r[2]) + "%";
    fill.classList.toggle("warn", r[2] >= 60);
    val.textContent = riskLabel(r[2]);
    val.classList.toggle("warn", r[2] >= 60);
  });
  var offIds = Object.keys(state.cofactors).filter(function(id){ return !state.cofactors[id]; });
  var status = $("meterStatus");
  if(status){
    if(offIds.length){
      var names = offIds.map(function(id){ return cofactorById(id).symbol; }).join(" / ");
      status.innerHTML = '<span class="status-dot" aria-hidden="true"></span>ボトルネック発生中：<strong>'+esc(names)+'</strong> がOFF（下のCOFACTOR MATRIXで戻せます）';
      status.classList.add("warn");
    } else {
      status.innerHTML = '<span class="status-dot ok" aria-hidden="true"></span>全補因子ON ／ ボトルネックなし';
      status.classList.remove("warn");
    }
  }
  return sim;
}

/* ---------- Circuit diagram ---------- */
function nodeLabel(step){
  if(state.resolution==="simple"){
    if(step.label) return {main:step.label, sub:""};
    return {main:step.product, sub:""};
  }
  if(step.label) return {main:step.label, sub:step.substrate+" → "+step.product};
  return {main:step.substrate+" → "+step.product, sub:""};
}
function wrapText(text, max){
  /* split long Japanese/arrow labels into up to 2 lines */
  if(text.length <= max) return [text];
  var arrow = text.indexOf("→");
  if(arrow > 0) return [text.slice(0,arrow+1), text.slice(arrow+1).trim()];
  var mid = Math.ceil(text.length/2);
  return [text.slice(0,mid), text.slice(mid)];
}
function nodeText(step, x, y, anchor){
  var lab = nodeLabel(step);
  var lines = wrapText(lab.main, 13);
  var out = "";
  var startY = y - (lines.length-1)*8 + (state.resolution==="detail" ? -8 : 0);
  lines.forEach(function(line,i){
    out += '<text class="n-main" x="'+x+'" y="'+(startY+i*16)+'" text-anchor="'+anchor+'" dominant-baseline="middle">'+esc(line)+'</text>';
  });
  var subY = startY + lines.length*16;
  if(state.resolution==="detail"){
    out += '<text class="n-sub" x="'+x+'" y="'+subY+'" text-anchor="'+anchor+'" dominant-baseline="middle">'+esc(step.enzyme.length>18?step.enzyme.slice(0,18)+"…":step.enzyme)+'</text>';
    out += '<text class="n-energy" x="'+x+'" y="'+(subY+15)+'" text-anchor="'+anchor+'" dominant-baseline="middle">'+esc(step.energy)+'</text>';
  } else if(state.resolution==="standard" && step.cofactors.length){
    var syms = step.cofactors.map(function(id){return cofactorById(id).symbol;}).join(" · ");
    out += '<text class="n-energy" x="'+x+'" y="'+subY+'" text-anchor="'+anchor+'" dominant-baseline="middle">'+esc(syms)+'</text>';
  } else if(state.resolution==="simple"){
    out += '<text class="n-energy" x="'+x+'" y="'+subY+'" text-anchor="'+anchor+'" dominant-baseline="middle">'+esc(step.energy)+'</text>';
  }
  return out;
}
function arrowV(x, y1, y2, bottleneck){
  var cls = bottleneck ? " bottleneck" : "";
  return '<line class="arrow'+cls+'" x1="'+x+'" y1="'+y1+'" x2="'+x+'" y2="'+(y2-7)+'"/>' +
         '<path class="arrow-head'+cls+'" d="M'+(x-5)+' '+(y2-8)+' L'+(x+5)+' '+(y2-8)+' L'+x+' '+y2+' Z"/>';
}
function linearDiagram(steps, opts){
  opts = opts || {};
  var W = 360, nodeW = 304, nodeH = state.resolution==="detail" ? 72 : 62, gap = 24;
  var H = steps.length*(nodeH+gap) - gap + 16;
  var x = (W-nodeW)/2;
  var out = '<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="回路図">';
  var animHtml = "";
  if(opts.membrane){
    out += '<rect class="membrane" x="8" y="4" width="'+(W-16)+'" height="'+(H-8)+'" rx="8"/>';
    out += '<text class="center-label" x="'+(W-16)+'" y="20" text-anchor="end">INNER MEMBRANE</text>';
  }
  if(opts.membrane){
    var cy0 = 8 + nodeH/2, cy5 = 8 + 5*(nodeH+gap) + nodeH/2;
    out += '<path class="flow-rail" d="M338 '+cy0+' L338 '+cy5+'"/>';
    [0,3,5].forEach(function(idx){
      var cy = 8 + idx*(nodeH+gap) + nodeH/2;
      out += '<path class="flow-rail" d="M30 '+cy+' L16 '+cy+' L16 18"/>';
    });
    out += '<text class="flow-label" x="16" y="13" text-anchor="middle">H⁺</text>';
    out += '<text class="flow-label" x="338" y="'+(cy5+26)+'" text-anchor="middle">e⁻</text>';
  }
  steps.forEach(function(step,i){
    var y = 8 + i*(nodeH+gap);
    if(i>0) out += arrowV(W/2, y-gap+2, y, stepBottleneck(step) || stepBottleneck(steps[i-1]));
    var bn = stepBottleneck(step);
    out += '<g class="node'+(bn?" bottleneck":"")+'" data-step="'+step.id+'" tabindex="0" role="button" aria-label="'+esc(step.substrate+"から"+step.product)+'">';
    out += '<rect x="'+x+'" y="'+y+'" width="'+nodeW+'" height="'+nodeH+'" rx="6"/>';
    out += '<text class="n-num" x="'+(x+10)+'" y="'+(y+15)+'">'+esc((step.label? "ETC " : "STEP ") + step.num)+'</text>';
    if(bn) out += '<text class="n-num" x="'+(x+nodeW-10)+'" y="'+(y+15)+'" text-anchor="end" style="fill:#FF5500">▲ BOTTLENECK</text>';
    out += nodeText(step, W/2, y+nodeH/2+6, "middle");
    out += '</g>';
    if(bn){
      var pcx = opts.membrane ? 338 : W/2;
      var pcy = i>0 ? y-13 : y+nodeH/2;
      animHtml += '<circle class="warn-pulse" cx="'+pcx+'" cy="'+pcy+'" r="9"/>';
    }
  });
  if(opts.membrane){
    var ecy0 = 8 + nodeH/2, ecy5 = 8 + 5*(nodeH+gap) + nodeH/2, vcy = 8 + 6*(nodeH+gap) + nodeH/2;
    animHtml += '<path id="etcFlowPath" d="M338 '+ecy0+' L338 '+ecy5+'" fill="none" stroke="none"/>';
    for(var d=0;d<5;d++) animHtml += '<circle class="flow-dot electron" data-path="etcFlowPath" data-kind="etc" data-offset="'+(d/5)+'" cx="338" cy="'+ecy0+'" r="4"/>';
    [0,3,5].forEach(function(idx){
      var cy = 8 + idx*(nodeH+gap) + nodeH/2;
      animHtml += '<path id="protonPath'+idx+'" d="M30 '+cy+' L16 '+cy+' L16 18" fill="none" stroke="none"/>';
      for(var p=0;p<2;p++) animHtml += '<circle class="flow-dot proton" data-path="protonPath'+idx+'" data-kind="proton" data-offset="'+(p/2)+'" cx="30" cy="'+cy+'" r="3.4"/>';
    });
    animHtml += '<g class="rotor" id="etcRotor" data-cx="330" data-cy="'+vcy+'">' +
      '<circle cx="330" cy="'+vcy+'" r="16"/>' +
      '<line x1="317" y1="'+vcy+'" x2="343" y2="'+vcy+'"/>' +
      '<line x1="323.5" y1="'+(vcy-11.3)+'" x2="336.5" y2="'+(vcy+11.3)+'"/>' +
      '<line x1="336.5" y1="'+(vcy-11.3)+'" x2="323.5" y2="'+(vcy+11.3)+'"/></g>';
  }
  out += '<g class="anim-layer">' + animHtml + '</g>';
  out += '</svg>';
  return out;
}
function tcaDiagram(steps){
  var W = 360, H = 368, cx = 180, cy = 184, R = 124, r = 44;
  var out = '<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="クエン酸回路 円形図">';
  out += '<circle cx="'+cx+'" cy="'+cy+'" r="'+R+'" fill="none" stroke="#D0D0C8" stroke-width="1.5" stroke-dasharray="4 4"/>';
  steps.forEach(function(step,i){
    var a1 = -Math.PI/2 + i*(Math.PI*2/8);
    var a2 = -Math.PI/2 + (i+1)*(Math.PI*2/8);
    var am = (a1+a2)/2;
    var ax = cx + R*Math.cos(am), ay = cy + R*Math.sin(am);
    var bn = stepBottleneck(step) || stepBottleneck(steps[(i+1)%8]);
    var cls = bn ? " bottleneck" : "";
    /* tangent arrowhead */
    var tx = -Math.sin(am), ty = Math.cos(am);
    var px = Math.cos(am), py = Math.sin(am);
    out += '<path class="arrow-head'+cls+'" d="M'+(ax+tx*8)+' '+(ay+ty*8)+' L'+(ax-tx*6+px*5)+' '+(ay-ty*6+py*5)+' L'+(ax-tx*6-px*5)+' '+(ay-ty*6-py*5)+' Z"/>';
  });
  out += '<text class="center-label" x="'+cx+'" y="'+(cy-16)+'" text-anchor="middle">TURNS</text>';
  out += '<text class="center-value" x="'+cx+'" y="'+(cy+8)+'" text-anchor="middle">2.0</text>';
  out += '<text class="center-label" x="'+cx+'" y="'+(cy+28)+'" text-anchor="middle">/ GLUCOSE</text>';
  steps.forEach(function(step,i){
    var a = -Math.PI/2 + i*(Math.PI*2/8);
    var x = cx + R*Math.cos(a), y = cy + R*Math.sin(a);
    var bn = stepBottleneck(step);
    out += '<g class="node'+(bn?" bottleneck":"")+'" data-step="'+step.id+'" tabindex="0" role="button" aria-label="'+esc(step.substrate+"から"+step.product)+'">';
    out += '<circle cx="'+x+'" cy="'+y+'" r="'+r+'"/>';
    out += '<text class="n-num" x="'+x+'" y="'+(y-r+13)+'" text-anchor="middle">'+step.num+'</text>';
    var main = state.resolution==="simple" ? step.product : step.product;
    var lines = wrapText(main, 7);
    lines.forEach(function(line,j){
      out += '<text class="n-main" x="'+x+'" y="'+(y-4+(j-(lines.length-1)/2)*15)+'" text-anchor="middle" dominant-baseline="middle" font-size="12.5">'+esc(line)+'</text>';
    });
    var sub = "";
    if(state.resolution==="detail") sub = step.energy;
    else if(step.cofactors.length) sub = step.cofactors.map(function(id){return cofactorById(id).symbol;}).join("·");
    if(sub) out += '<text class="n-energy" x="'+x+'" y="'+(y+r-12)+'" text-anchor="middle">'+esc(sub)+'</text>';
    out += '</g>';
  });
  var animHtml = '<path id="tcaFlowPath" d="M'+cx+' '+(cy-R)+' A'+R+' '+R+' 0 1 1 '+(cx-0.01)+' '+(cy-R)+'" fill="none" stroke="none"/>';
  steps.forEach(function(step,i){
    if(!stepBottleneck(step)) return;
    var a = -Math.PI/2 + i*(Math.PI*2/8) - 0.34;
    animHtml += '<circle class="warn-pulse" cx="'+(cx+R*Math.cos(a))+'" cy="'+(cy+R*Math.sin(a))+'" r="10"/>';
  });
  for(var d=0;d<6;d++) animHtml += '<circle class="flow-dot" data-path="tcaFlowPath" data-kind="tca" data-offset="'+(d/6)+'" cx="'+cx+'" cy="'+(cy-R)+'" r="4"/>';
  out += '<g class="anim-layer">' + animHtml + '</g>';
  out += '</svg>';
  return out;
}
function pdhDiagram(steps){
  var step = steps[0];
  var bn = stepBottleneck(step);
  var W = 360, H = 300;
  var out = '<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="PDHリンク反応">';
  out += '<rect class="membrane" x="8" y="8" width="'+(W-16)+'" height="'+(H-16)+'" rx="10"/>';
  out += '<text class="center-label" x="'+(W/2)+'" y="34" text-anchor="middle">MITOCHONDRIA / MATRIX</text>';
  out += '<g class="node" data-step="'+step.id+'" tabindex="0"><rect x="80" y="48" width="200" height="44" rx="6"/>' +
         '<text class="n-main" x="'+(W/2)+'" y="70" text-anchor="middle" dominant-baseline="middle">ピルビン酸 ×2</text></g>';
  out += arrowV(W/2, 94, 122, bn);
  out += '<g class="node'+(bn?" bottleneck":"")+'" data-step="'+step.id+'" tabindex="0" role="button" aria-label="PDH複合体">';
  out += '<rect x="45" y="124" width="270" height="72" rx="6"/>';
  out += '<text class="n-num" x="58" y="142">GATE / PDH COMPLEX</text>';
  if(bn) out += '<text class="n-num" x="302" y="142" text-anchor="end" style="fill:#FF5500">▲ BOTTLENECK</text>';
  out += '<text class="n-main" x="'+(W/2)+'" y="162" text-anchor="middle" font-size="15">PDH複合体</text>';
  var syms = step.cofactors.map(function(id){return cofactorById(id).symbol;}).join(" · ");
  out += '<text class="n-energy" x="'+(W/2)+'" y="183" text-anchor="middle">'+esc(state.resolution==="simple" ? step.energy : syms)+'</text>';
  out += '</g>';
  out += arrowV(W/2, 198, 226, bn);
  if(bn) out += '<g class="anim-layer"><circle class="warn-pulse" cx="'+(W/2)+'" cy="110" r="10"/></g>';
  out += '<g class="node" data-step="'+step.id+'" tabindex="0"><rect x="80" y="228" width="200" height="44" rx="6"/>' +
         '<text class="n-main" x="'+(W/2)+'" y="250" text-anchor="middle" dominant-baseline="middle">アセチルCoA ×2</text></g>';
  out += '</svg>';
  return out;
}

function renderPhaseTabs(){
  $("phaseTabs").innerHTML = D.phases.map(function(p){
    var bn = stepsOf(p.id).some(stepBottleneck);
    return '<button type="button" role="tab" class="phase-tab'+(state.phase===p.id?" is-active":"")+(bn?" has-bottleneck":"")+'" data-phase="'+p.id+'" aria-selected="'+(state.phase===p.id)+'">' +
      '<span class="p-dot"></span><span class="p-num mono">'+p.num+' '+p.en+'</span><span class="p-name">'+p.name+'</span></button>';
  }).join("");
}
function renderDiagram(){
  var phase = phaseById(state.phase);
  var steps = stepsOf(state.phase);
  $("phaseInfo").innerHTML =
    '<div class="ph-title">'+esc(phase.name)+'</div>' +
    '<div class="ph-meta mono">'+esc(phase.en)+' / '+esc(phase.place)+'</div>' +
    '<p class="ph-summary">'+esc(phase.summary)+'</p>' +
    '<span class="ph-yield mono">'+esc(phase.yieldText)+'</span>';
  var html;
  if(state.phase==="tca") html = tcaDiagram(steps);
  else if(state.phase==="pdh") html = pdhDiagram(steps);
  else if(state.phase==="etc") html = linearDiagram(steps, {membrane:true});
  else html = linearDiagram(steps, {});
  $("diagramWrap").innerHTML = html;
  Array.prototype.forEach.call($("diagramWrap").querySelectorAll(".node"), function(node){
    node.addEventListener("click", function(){ openDetail(node.getAttribute("data-step")); });
    node.addEventListener("keydown", function(e){
      if(e.key==="Enter" || e.key===" "){ e.preventDefault(); openDetail(node.getAttribute("data-step")); }
    });
  });
  renderStepList(steps);
}
function renderStepList(steps){
  var el = $("stepList");
  if(!el) return;
  el.innerHTML = '<div class="step-list-head mono">STEPS / ステップ一覧</div>' + steps.map(function(step){
    var bn = stepBottleneck(step);
    var title = step.label ? step.label : step.substrate+" → "+step.product;
    var syms = step.cofactors.length
      ? step.cofactors.map(function(id){ return cofactorById(id).symbol; }).join(" · ")
      : "補因子なし";
    return '<button type="button" class="step-row'+(bn?" bottleneck":"")+'" data-step-row="'+step.id+'">' +
      '<span class="sr-num mono">'+step.num+'</span>' +
      '<span class="sr-main"><span class="sr-title">'+esc(title)+'</span>' +
      '<span class="sr-sub">'+esc(step.enzyme)+' ／ '+esc(syms)+'</span></span>' +
      '<span class="sr-energy mono">'+esc(step.energy)+'</span>' +
      (bn ? '<span class="sr-badge mono">▲ 詰まり</span>' : '<span class="sr-arrow" aria-hidden="true">›</span>') +
      '</button>';
  }).join("");
  Array.prototype.forEach.call(el.querySelectorAll("[data-step-row]"), function(btn){
    btn.addEventListener("click", function(){ openDetail(btn.getAttribute("data-step-row")); });
  });
}
function renderResolution(){
  Array.prototype.forEach.call($("resolutionToggle").querySelectorAll("button"), function(b){
    b.classList.toggle("is-active", b.getAttribute("data-res")===state.resolution);
  });
}

/* ---------- Cofactor matrix ---------- */
function renderMatrix(){
  var toggles = D.cofactors.filter(function(c){return c.toggle;});
  $("cofactorGrid").innerHTML = toggles.map(function(c){
    var on = state.cofactors[c.id];
    return '<button type="button" class="cofactor-cell '+(on?"is-on":"is-off")+'" data-cofactor="'+c.id+'" aria-pressed="'+on+'" aria-label="'+esc(c.name)+' '+(on?"ON":"OFF")+'">' +
      '<span class="cf-symbol">'+esc(c.symbol)+'</span>' +
      '<span class="cf-name">'+esc(c.name)+'<br><span class="cf-state">'+(on?"ON":"OFF")+'</span></span>' +
      '<span class="switch" aria-hidden="true"></span></button>';
  }).join("");
  Array.prototype.forEach.call($("cofactorGrid").querySelectorAll("[data-cofactor]"), function(btn){
    btn.addEventListener("click", function(){
      var id = btn.getAttribute("data-cofactor");
      state.cofactors[id] = !state.cofactors[id];
      save(); refreshSimulation();
    });
  });
}
function refreshSimulation(){
  renderMeter(); renderPhaseTabs(); renderDiagram(); renderMatrix(); renderCofactorCards();
  if($("pathwayModel")) renderPathwaySliders();
}

/* ---------- Detail sheet ---------- */
var lastFocus = null;
function openDetail(stepId){
  var step = stepById(stepId);
  if(!step) return;
  var phase = phaseById(step.phase);
  var chips = step.cofactors.length
    ? step.cofactors.map(function(id){
        var c = cofactorById(id);
        var off = isOff(id);
        return '<span class="cf-chip'+(off?" off":"")+'">'+esc(c.symbol)+(off?" OFF":"")+'</span>';
      }).join("")
    : '<span class="cf-chip">なし</span>';
  var title = step.label ? esc(step.label) : esc(step.substrate)+' <span class="arrow-txt">→</span> '+esc(step.product);
  $("detailContent").innerHTML =
    '<div class="detail-phase">'+esc(phase.num+" "+phase.en+" / "+phase.place)+'</div>' +
    '<div class="detail-title">'+title+'</div>' +
    '<p class="detail-enzyme">'+esc(step.enzyme)+'</p>' +
    '<div class="detail-grid">' +
      '<div class="detail-cell"><h3>SUBSTRATE → PRODUCT</h3><p>'+esc(step.substrate)+' → '+esc(step.product)+'</p></div>' +
      '<div class="detail-cell"><h3>ENERGY</h3><p>'+esc(step.energy)+'</p></div>' +
      '<div class="detail-cell" style="grid-column:1/-1"><h3>COFACTORS</h3><div class="cf-chips">'+chips+'</div></div>' +
    '</div>' +
    '<div class="detail-feeling"><h3>WHEN STALLED / 滞ったときの体感</h3>'+esc(step.feeling)+'</div>';
  lastFocus = document.activeElement;
  $("sheetBackdrop").hidden = false;
  $("detailSheet").hidden = false;
  $("sheetClose").focus();
}
function closeDetail(){
  $("sheetBackdrop").hidden = true;
  $("detailSheet").hidden = true;
  if(lastFocus && lastFocus.focus) lastFocus.focus();
}

/* ---------- Cofactors tab ---------- */
function renderCofactorCards(){
  var nav = $("cofactorNav");
  if(nav){
    nav.innerHTML = D.cofactors.map(function(c){
      var off = c.toggle && !state.cofactors[c.id];
      return '<button type="button" class="cf-nav-chip mono'+(off?" is-off":"")+'" data-cf-nav="'+c.id+'">'+esc(c.symbol)+(off?" OFF":"")+'</button>';
    }).join("");
    Array.prototype.forEach.call(nav.querySelectorAll("[data-cf-nav]"), function(btn){
      btn.addEventListener("click", function(){
        var card = document.getElementById("cf-card-"+btn.getAttribute("data-cf-nav"));
        if(card) card.scrollIntoView({behavior: state.anim ? "smooth" : "auto", block:"start"});
      });
    });
  }
  $("cofactorCards").innerHTML = D.cofactors.map(function(c){
    var steps = D.steps.filter(function(s){return s.cofactors.indexOf(c.id)>=0;});
    var off = c.toggle && !state.cofactors[c.id];
    var stateTxt = c.toggle ? (off ? "OFF" : "ON") : "REF";
    var chips = steps.map(function(s){
      var ph = phaseById(s.phase);
      var name = s.label || (s.substrate+" → "+s.product);
      return '<button type="button" class="step-chip" data-jump="'+s.id+'"><span class="chip-phase">'+esc(ph.name)+'</span>'+esc(name)+'</button>';
    }).join("");
    return '<article class="cf-card'+(off?" is-off":"")+'" id="cf-card-'+c.id+'">' +
      '<div class="cf-card-head"><span class="sym">'+esc(c.symbol)+'</span><span class="nm">'+esc(c.name)+'</span>' +
      '<span class="kind">'+esc(c.kind)+'</span><span class="state">'+stateTxt+'</span></div>' +
      '<div class="cf-sec"><h3>ROLE / 役割</h3><p>'+esc(c.role)+'</p></div>' +
      '<div class="cf-sec"><h3>STEPS / 関与する全ステップ（'+steps.length+'）</h3><div class="step-chips">'+chips+'</div></div>' +
      '<div class="cf-sec"><h3>BOTTLENECK / 不足・機能低下時のモデル挙動</h3><p>'+esc(c.bottleneck)+'</p></div>' +
      '<div class="cf-sec"><h3>SIGNALS / 関連する体感サイン</h3><p>'+esc(c.signs)+'</p></div>' +
      '</article>';
  }).join("");
  Array.prototype.forEach.call($("cofactorCards").querySelectorAll("[data-jump]"), function(btn){
    btn.addEventListener("click", function(){
      var step = stepById(btn.getAttribute("data-jump"));
      state.phase = step.phase; save();
      switchTab("circuit");
      renderPhaseTabs(); renderDiagram();
      openDetail(step.id);
    });
  });
}

/* ---------- Pathways tab ---------- */
function renderFuel(){
  Array.prototype.forEach.call($("fuelToggle").querySelectorAll("button"), function(b){
    b.classList.toggle("is-active", b.getAttribute("data-fuel")===state.fuel);
  });
  var html;
  if(state.fuel==="glucose"){
    html =
    '<div class="route">' +
      '<div class="route-box"><div><div class="rb-name">グルコース</div><div class="rb-sub">食事・グリコーゲン由来</div></div><div class="rb-yield">START</div></div>' +
      '<div class="route-arrow">↓</div>' +
      '<div class="route-box"><div><div class="rb-name">解糖系</div><div class="rb-sub">細胞質基質</div></div><div class="rb-yield">正味ATP +2<br>細胞質NADH +2</div></div>' +
      '<div class="route-arrow">↓</div>' +
      '<div class="route-box"><div><div class="rb-name">PDHリンク反応</div><div class="rb-sub">B1・B2・B3・B5・リポアミド</div></div><div class="rb-yield">NADH +2<br>CO₂ +2</div></div>' +
      '<div class="route-arrow hot">↓ アセチルCoA ×2</div>' +
      '<div class="route-box"><div><div class="rb-name">クエン酸回路 ×2周</div><div class="rb-sub">マトリックス（複合体IIは内膜）</div></div><div class="rb-yield">GTP/ATP +2<br>NADH +6 / FADH₂相当 +2</div></div>' +
      '<div class="route-arrow">↓</div>' +
      '<div class="route-box"><div><div class="rb-name">電子伝達系＋ATP合成酵素</div><div class="rb-sub">内膜・酸化的リン酸化</div></div><div class="rb-yield">ATP 約26〜28</div></div>' +
    '</div>' +
    '<table class="compare-table"><tr><th>項目</th><th>糖質モード</th></tr>' +
    '<tr><td>合計ATP</td><td class="mono">約30〜32 / グルコース（基質レベル4＋酸化的リン酸化26〜28）</td></tr>' +
    '<tr><td>速度</td><td>解糖系は速く、NAD⁺再生が続けば酸素なしでもATPを作れる</td></tr>' +
    '<tr><td>弱点</td><td>PDH調節、NAD⁺再生、酸素供給。乳酸は老廃物ではなく再利用可能な燃料でもある</td></tr></table>' +
    '<p class="note-text" style="margin-top:10px">本アプリのメーター上限32は、細胞質NADHがリンゴ酸-アスパラギン酸シャトルで入る前提です。グリセロールリン酸シャトルでは約30 ATPになります。</p>';
  } else {
    html =
    '<div class="route">' +
      '<div class="route-box"><div><div class="rb-name">脂肪酸／ケトン体</div><div class="rb-sub">脂肪酸は主に脂肪組織、ケトン体は肝臓で生成</div></div><div class="rb-yield">START</div></div>' +
      '<div class="route-box skip"><div><div class="rb-name">解糖系</div><div class="rb-sub">スキップ</div></div><div class="rb-yield">—</div></div>' +
      '<div class="route-box skip"><div><div class="rb-name">PDHリンク反応</div><div class="rb-sub">脂肪酸・ケトン体由来のアセチルCoAはPDHを通らない</div></div><div class="rb-yield">—</div></div>' +
      '<div class="route-arrow hot">↓ β酸化 / ケトン体分解</div>' +
      '<div class="route-box"><div><div class="rb-name">アセチルCoA</div><div class="rb-sub">β酸化1周ごとにNADH＋FADH₂相当の電子。長鎖脂肪酸はカルニチン輸送を経る</div></div><div class="rb-yield">供給</div></div>' +
      '<div class="route-arrow">↓</div>' +
      '<div class="route-box"><div><div class="rb-name">クエン酸回路</div><div class="rb-sub">マトリックス（複合体IIは内膜）</div></div><div class="rb-yield">GTP/ATP +1 / 周<br>NADH +3 / FADH₂相当 +1</div></div>' +
      '<div class="route-arrow">↓</div>' +
      '<div class="route-box"><div><div class="rb-name">電子伝達系＋ATP合成酵素</div><div class="rb-sub">内膜・酸素が最終電子受容体</div></div><div class="rb-yield">ATP の大半</div></div>' +
    '</div>' +
    '<table class="compare-table"><tr><th>項目</th><th>脂質モード</th></tr>' +
    '<tr><td>合計ATP</td><td class="mono">パルミチン酸（C16:0）1分子で正味約106 ATP</td></tr>' +
    '<tr><td>速度</td><td>酸化的リン酸化に依存し、解糖系より立ち上がりは遅い。酸素あたりのATP効率は糖よりやや低い</td></tr>' +
    '<tr><td>弱点</td><td>カルニチン輸送、β酸化酵素、B2・B3・B5、Qプール、酸素供給</td></tr></table>' +
    '<p class="note-text" style="margin-top:10px">β酸化のFAD側電子はETF→ETF-ユビキノン酸化還元酵素→Qプールへ入り、複合体IIを通りません。パルミチン酸は活性化に2 ATP相当を使い、7周で8アセチルCoA・7NADH・7FADH₂相当を生じて正味約106 ATPです。ケトン体は肝臓で作られ、SCOTを欠く肝臓では使われず、肝外組織でβ-ヒドロキシ酪酸1分子あたり約21.5 ATP、アセト酢酸1分子あたり約19 ATPになります。</p>';
  }
  $("fuelView").innerHTML = html;
}
function renderPresets(){
  $("presetGrid").innerHTML = D.presets.map(function(p){
    return '<button type="button" class="preset-btn'+(state.preset===p.id?" is-active":"")+'" data-preset="'+p.id+'">' +
      '<span class="pr-en">'+p.en+'</span><span class="pr-name">'+p.name+'</span></button>';
  }).join("");
  Array.prototype.forEach.call($("presetGrid").querySelectorAll("[data-preset]"), function(btn){
    btn.addEventListener("click", function(){
      state.preset = btn.getAttribute("data-preset");
      var p = D.presets.filter(function(x){return x.id===state.preset;})[0];
      if(p){ state.fuelMix = p.mix; state.load = p.load; }
      save(); renderPresets(); renderPathwaySliders();
    });
  });
  if(state.preset==="custom"){
    $("presetView").innerHTML = '<p class="preset-note">CUSTOM / FUEL MIX・LOADスライダーで調整中です。プリセットを選ぶと代表的な状態に戻ります。</p>';
    return;
  }
  var p = D.presets.filter(function(x){return x.id===state.preset;})[0] || D.presets[0];
  var bars = D.phases.map(function(ph){
    var v = p.bars[ph.id];
    return '<div class="util-row"><span class="u-name">'+esc(ph.name)+'</span>' +
      '<span class="util-track"><span class="util-fill'+(v>=85?" hot":"")+'" style="width:'+v+'%"></span></span>' +
      '<span class="u-val">'+v+'%</span></div>';
  }).join("");
  $("presetView").innerHTML =
    '<div class="preset-meta"><span class="meta-chip">燃料：'+esc(p.fuel)+'</span>' +
    '<span class="meta-chip'+(p.lactate==="高"?" hot":"")+'">乳酸：'+esc(p.lactate)+'</span></div>' +
    bars + '<p class="preset-note">'+esc(p.note)+'</p>';
}

/* ---------- Quiz ---------- */
function quizCorrectCount(){
  return state.quiz.answers.filter(function(a,i){ return a === D.quiz[i].answer; }).length;
}
function renderQuiz(){
  var q = state.quiz;
  var total = D.quiz.length;
  var answered = q.answers.length;
  var correct = quizCorrectCount();
  $("quizScore").textContent = answered ? ("SCORE " + correct + "/" + answered + (q.best!==null ? "  BEST " + q.best + "/" + total : "")) : (q.best!==null ? "BEST " + q.best + "/" + total : "");
  var progress = D.quiz.map(function(_,i){
    var cls = "";
    if(i < answered) cls = q.answers[i]===D.quiz[i].answer ? "done" : "wrong";
    return '<i class="'+cls+'"></i>';
  }).join("");
  if(q.finished || q.index >= total){
    var pct = Math.round(correct/total*100);
    $("quizView").innerHTML =
      '<div class="quiz-progress">'+progress+'</div>' +
      '<div class="quiz-result"><div class="quiz-qnum">RESULT</div>' +
      '<div class="big">'+correct+' / '+total+'</div>' +
      '<p class="sub">正答率 '+pct+'%'+(q.best!==null ? '（ベスト '+q.best+'/'+total+'）' : '')+'</p></div>' +
      '<button type="button" class="quiz-next" id="quizRetry">もう一度挑戦する</button>';
    $("quizRetry").addEventListener("click", function(){
      state.quiz.index = 0; state.quiz.answers = []; state.quiz.finished = false;
      save(); renderQuiz();
    });
    return;
  }
  var item = D.quiz[q.index];
  var chosen = q.answers[q.index];
  var keys = ["A","B","C","D"];
  var opts = item.options.map(function(opt,i){
    var cls = "";
    if(chosen !== undefined){
      if(i === item.answer) cls = " is-correct";
      else if(i === chosen) cls = " is-wrong";
    }
    return '<button type="button" class="quiz-option'+cls+'" data-opt="'+i+'"'+(chosen!==undefined?" disabled":"")+'>' +
      '<span class="opt-key">'+keys[i]+'</span><span>'+esc(opt)+'</span></button>';
  }).join("");
  var explain = "";
  if(chosen !== undefined){
    var ok = chosen === item.answer;
    explain = '<div class="quiz-explain"><span class="verdict'+(ok?"":" bad")+'">'+(ok?"CORRECT / 正解":"WRONG / 不正解")+'</span>'+esc(item.explain)+'</div>' +
      '<button type="button" class="quiz-next" id="quizNext">'+(q.index+1>=total ? "結果を見る" : "次の問題へ")+'</button>';
  }
  $("quizView").innerHTML =
    '<div class="quiz-progress">'+progress+'</div>' +
    '<div class="quiz-qnum">QUESTION '+(q.index+1)+' / '+total+'</div>' +
    '<p class="quiz-question">'+esc(item.q)+'</p>' +
    '<div class="quiz-options">'+opts+'</div>' + explain;
  Array.prototype.forEach.call($("quizView").querySelectorAll("[data-opt]"), function(btn){
    btn.addEventListener("click", function(){
      if(state.quiz.answers[state.quiz.index] !== undefined) return;
      state.quiz.answers[state.quiz.index] = Number(btn.getAttribute("data-opt"));
      save(); renderQuiz();
    });
  });
  var next = $("quizNext");
  if(next) next.addEventListener("click", function(){
    if(state.quiz.index+1 >= total){
      state.quiz.finished = true;
      state.quiz.plays = (state.quiz.plays||0) + 1;
      var c = quizCorrectCount();
      if(state.quiz.best===null || c > state.quiz.best) state.quiz.best = c;
    } else {
      state.quiz.index += 1;
    }
    save(); renderQuiz();
  });
}


/* ---------- Animation ---------- */
var flowDist = {tca:0, etc:0, proton:0};
var rotorAngle = 0, lastFrame = null, rafId = null;
function animFrame(ts){
  rafId = null;
  if(!state.anim) return;
  if(lastFrame===null) lastFrame = ts;
  var dt = Math.min(50, ts - lastFrame);
  lastFrame = ts;
  var sim = lastSim || simulate();
  flowDist.tca += dt * 0.075 * Math.max(0.04, sim.tcaFlux);
  var etcFactor = Math.max(0.04, sim.etcCap);
  flowDist.etc += dt * 0.055 * etcFactor;
  flowDist.proton += dt * 0.045 * etcFactor;
  rotorAngle = (rotorAngle + dt * 0.32 * (sim.eff/100)) % 360;
  if(!$("panel-circuit").hidden){
    Array.prototype.forEach.call(document.querySelectorAll(".flow-dot[data-path]"), function(dot){
      var path = document.getElementById(dot.getAttribute("data-path"));
      if(!path || !path.getTotalLength) return;
      var len = path.getTotalLength();
      var kind = dot.getAttribute("data-kind");
      var base = kind==="tca" ? flowDist.tca : kind==="proton" ? flowDist.proton : flowDist.etc;
      var pos = ((base + parseFloat(dot.getAttribute("data-offset"))*len) % len + len) % len;
      var pt = path.getPointAtLength(pos);
      dot.setAttribute("cx", pt.x); dot.setAttribute("cy", pt.y);
    });
    var rotor = document.getElementById("etcRotor");
    if(rotor) rotor.setAttribute("transform", "rotate("+rotorAngle+" "+rotor.getAttribute("data-cx")+" "+rotor.getAttribute("data-cy")+")");
  }
  rafId = requestAnimationFrame(animFrame);
}
function applyAnim(){
  document.body.classList.toggle("anim-off", !state.anim);
  var btn = $("animToggle");
  btn.textContent = state.anim ? "ANIM: ON" : "ANIM: OFF";
  btn.setAttribute("aria-pressed", String(state.anim));
  if(state.anim){
    if(rafId===null){ lastFrame = null; rafId = requestAnimationFrame(animFrame); }
  } else if(rafId!==null){
    cancelAnimationFrame(rafId); rafId = null;
  }
}

/* ---------- Symptom rescue ---------- */
function renderSymptoms(){
  $("symptomCards").innerHTML = D.symptoms.map(function(sy,i){
    var chips = sy.cofactors.map(function(id){
      return '<span class="cf-chip">'+esc(cofactorById(id).symbol)+'</span>';
    }).join("");
    return '<details class="symptom-card"><summary><span class="sy-num">S'+(i+1)+'</span>' +
      '<span class="sy-title">'+esc(sy.title)+'</span><span class="sy-en">'+esc(sy.en)+'</span></summary>' +
      '<div class="symptom-body"><p>'+esc(sy.mechanism)+'</p>' +
      '<div class="cf-chips">'+chips+'</div><p>'+esc(sy.aux)+'</p>' +
      '<button type="button" class="reproduce-btn" data-symptom="'+sy.id+'">この状態をシミュレーターで再現</button>' +
      '</div></details>';
  }).join("");
  Array.prototype.forEach.call($("symptomCards").querySelectorAll("[data-symptom]"), function(btn){
    btn.addEventListener("click", function(){
      var sy = D.symptoms.filter(function(x){return x.id===btn.getAttribute("data-symptom");})[0];
      if(!sy) return;
      for(var k in state.cofactors) state.cofactors[k] = true;
      sy.reproduceOff.forEach(function(id){ if(id in state.cofactors) state.cofactors[id] = false; });
      state.phase = sy.phase;
      save();
      switchTab("circuit");
      refreshSimulation();
      var node = $("diagramWrap").querySelector('[data-step="'+sy.stepId+'"]');
      if(node){
        node.classList.add("selected");
        node.scrollIntoView({behavior: state.anim ? "smooth" : "auto", block:"center"});
      }
    });
  });
}

/* ---------- Pathways sliders ---------- */
function clamp(v,lo,hi){ return Math.max(lo, Math.min(hi, v)); }
function pathwayModel(mix, load){
  var m = mix/100, L = load/100;
  var glycolysis = clamp((1-m)*(16 + 84*Math.pow(L,1.25)) + m*(5 + 26*L*L), 2, 100);
  var beta = clamp(m*(24 + 76*L)*(1 - 0.38*L*L) + (1-m)*(4 + 10*L), 2, 100);
  var tca = clamp(28 + 66*L*(0.72 + 0.28*m) - 26*Math.max(0,L-0.78)/0.22*(1-m), 5, 100);
  var etc = clamp(28 + 68*L*(0.7 + 0.3*m) - 22*Math.max(0,L-0.8)/0.2, 5, 100);
  var eff = 98
    - 34*Math.max(0,L-0.62)/0.38*(1 - 0.45*m)
    - 26*m*Math.max(0,L-0.68)/0.32
    - 6*m*(1-L);
  var lactate = clamp((1-m)*Math.pow(L,2.2)*112 + m*Math.pow(L,3)*38 - 4, 0, 100);
  return {glycolysis:glycolysis, beta:beta, tca:tca, etc:etc,
          eff:clamp(eff,40,99), lactate:lactate};
}
function renderPathwaySliders(){
  var mix = clamp(Math.round(state.fuelMix),0,100);
  var load = clamp(Math.round(state.load),0,100);
  state.fuelMix = mix; state.load = load;
  $("fuelMixSlider").value = mix;
  $("loadSlider").value = load;
  $("fuelMixValue").textContent = "糖質 "+(100-mix)+"% / 脂質 "+mix+"%";
  $("loadValue").textContent = load+"%";
  var model = pathwayModel(mix, load);
  var sim = lastSim || simulate();
  var effPred = model.eff * (sim.eff/100);
  var lactateVal = clamp(model.lactate*0.7 + sim.lactate*0.3, 0, 100);
  var rows = [["解糖系",model.glycolysis],["β酸化",model.beta],
              ["クエン酸回路",model.tca],["電子伝達系",model.etc]];
  var bars = rows.map(function(r){
    var v = Math.round(r[1]);
    return '<div class="util-row"><span class="u-name">'+r[0]+'</span>' +
      '<span class="util-track"><span class="util-fill'+(v>=85?" hot":"")+'" style="width:'+v+'%"></span></span>' +
      '<span class="u-val">'+v+'%</span></div>';
  }).join("");
  $("pathwayModel").innerHTML = bars +
    '<div class="model-summary">' +
    '<div class="model-cell"><h3>ATP EFFICIENCY / 予想産生効率</h3><span class="model-value'+(effPred<70?" warn":"")+'">'+Math.round(effPred)+'%</span></div>' +
    '<div class="model-cell"><h3>LACTATE RISK / 乳酸リスク</h3><span class="model-value'+(lactateVal>=60?" warn":"")+'">'+riskLabel(lactateVal)+'</span></div>' +
    '</div>';
}
function onSliderInput(){
  state.fuelMix = Number($("fuelMixSlider").value);
  state.load = Number($("loadSlider").value);
  state.preset = "custom";
  var fuel = state.fuelMix >= 50 ? "lipid" : "glucose";
  if(fuel !== state.fuel){ state.fuel = fuel; renderFuel(); }
  Array.prototype.forEach.call($("presetGrid").querySelectorAll("[data-preset]"), function(b){
    b.classList.remove("is-active");
  });
  save(); renderPathwaySliders();
}

/* ---------- JSON export / import ---------- */
function exportJson(){
  var payload = {
    app:"ATP ENGINE", version:4, dataRevision:(D.meta&&D.meta.revision)||"2026-12-30", exportedAt:new Date().toISOString(),
    state:{resolution:state.resolution, fuel:state.fuel, preset:state.preset,
           phase:state.phase, cofactors:state.cofactors, quiz:state.quiz,
           anim:state.anim, fuelMix:state.fuelMix, load:state.load}
  };
  var blob = new Blob([JSON.stringify(payload,null,2)], {type:"application/json"});
  var url = URL.createObjectURL(blob);
  var a = document.createElement("a");
  a.href = url; a.download = "atp-engine-data.json";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function(){ URL.revokeObjectURL(url); }, 1000);
  var st = $("dataStatus"); st.textContent = "EXPORTED / atp-engine-data.json"; st.classList.remove("warn");
}
function importJson(file){
  var st = $("dataStatus");
  var reader = new FileReader();
  reader.onload = function(){
    try{
      var data = JSON.parse(String(reader.result));
      var src = data && data.state ? data.state : data;
      if(!src || typeof src !== "object") throw new Error("invalid");
      if(["simple","standard","detail"].indexOf(src.resolution)>=0) state.resolution = src.resolution;
      if(["glucose","lipid"].indexOf(src.fuel)>=0) state.fuel = src.fuel;
      if(typeof src.preset === "string") state.preset = src.preset;
      if(D.phases.some(function(p){return p.id===src.phase;})) state.phase = src.phase;
      if(src.cofactors) for(var k in state.cofactors) if(k in src.cofactors) state.cofactors[k] = !!src.cofactors[k];
      if(src.quiz && Array.isArray(src.quiz.answers)) state.quiz = Object.assign(state.quiz, src.quiz);
      if(typeof src.anim === "boolean") state.anim = src.anim;
      if(typeof src.fuelMix === "number") state.fuelMix = clamp(src.fuelMix,0,100);
      if(typeof src.load === "number") state.load = clamp(src.load,0,100);
      save();
      renderResolution(); refreshSimulation(); renderFuel(); renderPresets(); renderQuiz(); applyAnim();
      st.textContent = "IMPORTED / 設定を反映しました"; st.classList.remove("warn");
    }catch(e){
      st.textContent = "IMPORT FAILED / JSONを確認してください"; st.classList.add("warn");
    }
  };
  reader.readAsText(file);
}

/* ---------- Tabs ---------- */
var tabScroll = {};
function switchTab(tab){
  tabScroll[state.tab] = window.scrollY || 0;
  state.tab = tab;
  ["circuit","cofactors","pathways","lab"].forEach(function(t){
    $("panel-"+t).hidden = t !== tab;
  });
  Array.prototype.forEach.call(document.querySelectorAll(".tab-btn"), function(b){
    b.classList.toggle("is-active", b.getAttribute("data-tab")===tab);
  });
  window.scrollTo(0, tabScroll[tab] || 0);
}

/* ---------- Wire up ---------- */
Array.prototype.forEach.call(document.querySelectorAll(".tab-btn"), function(b){
  b.addEventListener("click", function(){ switchTab(b.getAttribute("data-tab")); });
});
$("phaseTabs").addEventListener("click", function(e){
  var btn = e.target.closest("[data-phase]");
  if(!btn) return;
  state.phase = btn.getAttribute("data-phase"); save();
  renderPhaseTabs(); renderDiagram();
});
$("resolutionToggle").addEventListener("click", function(e){
  var btn = e.target.closest("[data-res]");
  if(!btn) return;
  state.resolution = btn.getAttribute("data-res"); save();
  renderResolution(); renderDiagram();
});
$("cofactorAllOn").addEventListener("click", function(){
  for(var k in state.cofactors) state.cofactors[k] = true;
  save(); refreshSimulation();
});
$("fuelToggle").addEventListener("click", function(e){
  var btn = e.target.closest("[data-fuel]");
  if(!btn) return;
  state.fuel = btn.getAttribute("data-fuel");
  state.fuelMix = state.fuel==="lipid" ? 85 : 15;
  save(); renderFuel(); renderPathwaySliders();
});
$("quizReset").addEventListener("click", function(){
  state.quiz = {index:0, answers:[], finished:false, best:null, plays:0};
  save(); renderQuiz();
});
$("animToggle").addEventListener("click", function(){
  state.anim = !state.anim; save(); applyAnim();
});
$("fuelMixSlider").addEventListener("input", onSliderInput);
$("loadSlider").addEventListener("input", onSliderInput);
$("exportJson").addEventListener("click", exportJson);
$("importJsonBtn").addEventListener("click", function(){ $("importJsonFile").click(); });
$("importJsonFile").addEventListener("change", function(e){
  if(e.target.files && e.target.files[0]) importJson(e.target.files[0]);
  e.target.value = "";
});
$("sheetClose").addEventListener("click", closeDetail);
$("sheetCloseTop").addEventListener("click", closeDetail);
$("sheetBackdrop").addEventListener("click", closeDetail);
document.addEventListener("keydown", function(e){
  if(e.key==="Escape" && !$("detailSheet").hidden) closeDetail();
});

/* ---------- Init ---------- */
renderResolution();
renderSymptoms();
refreshSimulation();
renderFuel();
renderPresets();
renderPathwaySliders();
renderQuiz();
applyAnim();
switchTab("circuit");

if("serviceWorker" in navigator){
  window.addEventListener("load", function(){
    navigator.serviceWorker.register("./sw.js").catch(function(){});
  });
}
})();
