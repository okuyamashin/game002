'use strict';
// Colour themes. Each theme sets the page frame (through html[data-theme] in the
// stylesheet), the backdrop, the 2D board and the 3D board. Towers and enemies keep
// their own colours in every theme, so they read the same way everywhere.
const THEMES={
  // The original look: a navy sky with stardust, a planet and asteroids.
  deep:{
    id:'deep',label:'深宇宙',
    ui:{
      icon:'#effaff',play:'#07273a',bracket:'#effaff',
      slot:'#d1e6ff',slotHover:'#95ffdf',slotHalo:'#050b1ccc',
      tag:'#07132b',tagSoft:'#07132bdd',tagEdge:'#4a6390',shadow:'#070b1ab0',
      arrowFlash:'#fffbd7'
    },
    scene:{
      sky:0xd6eeff,ground:0x3a3880,skyPower:1.15,
      lamps:[[0xfffaff,3],[0x41caff,2.7],[0x9982ff,1.2]],
      glass:{base:[.12,.52,.91],rim:[.86,1,1],alpha:1},
      film:{gain:1.25,rim:[.8,.97,1],alpha:1},
      // A see-through pattern laid over the pipes and the stations' film.
      pattern:{kind:'honeycomb',tint:[.75,.95,1],strength:.55,size:16},
      station:{shell:[0x14559a,0x087f97,0x244aaa,0x4539a7,0x0e658f],accent:[0x59caff,0x45f6ec,0x64acff,0x939aff,0x40dcff],
        frame:0x0d1c38,corner:0x6489b4,spark:0xeaffff,core:0x123a78,coreOpacity:.2},
      seam:0x7fe8ff,band:0x8fd0ff,
      pad:{deck:0x0d1730,inner:0x152647,line:0x3f78b8,hub:0x1c2c4d,hubLine:0x4f9ee8,thread:0x58aaf4,
        idle:[0x2a6fb0,0xa8fff0],busy:0x3d8fd0,hover:0x9fffe4},
      gate:{frame:0x0d1c38,foot:0x1c2c4d,collar:0x14213d,spark:0xeaffff,corner:0x6489b4,
        entry:0xff455d,exit:0x27faff,entryFilm:0x8a1d3a,exitFilm:0x0b7f9a,dim:0x0a1430}
    }
  },
  // White paper and thin dark lines. Only towers, enemies and the two gates keep colour.
  mono:{
    id:'mono',label:'モノクローム',
    ui:{
      icon:'#1b1b1b',play:'#ffffff',bracket:'#1b1b1b',
      slot:'#5a5a5a',slotHover:'#000000',slotHalo:'#ffffffd9',
      tag:'#ffffff',tagSoft:'#ffffffe6',tagEdge:'#9a9a9a',shadow:'#0000002a',
      arrowFlash:'#1b1b1b'
    },
    scene:{
      sky:0xffffff,ground:0xd9d9d9,skyPower:1.6,
      lamps:[[0xffffff,1.6],[0xffffff,.8],[0xffffff,.5]],
      glass:{base:[.93,.93,.93],rim:[.12,.12,.12],alpha:.85},
      film:{gain:1,rim:[.1,.1,.1],alpha:.8},
      pattern:{kind:'hatch',tint:[.1,.1,.1],strength:.38,size:24},
      station:{shell:[0xf0f0f0,0xf0f0f0,0xf0f0f0,0xf0f0f0,0xf0f0f0],accent:[0x303030,0x303030,0x303030,0x303030,0x303030],
        frame:0x111111,corner:0x444444,spark:0x111111,core:0xd0d0d0,coreOpacity:.12},
      seam:0x1b1b1b,band:0x6a6a6a,
      pad:{deck:0xf4f4f4,inner:0xffffff,line:0x9a9a9a,hub:0xdcdcdc,hubLine:0x555555,thread:0x555555,
        idle:[0xb0b0b0,0x111111],busy:0x111111,hover:0x000000},
      gate:{frame:0x111111,foot:0x555555,collar:0xdedede,spark:0x111111,corner:0x444444,
        entry:0xd93844,exit:0x1d7fc0,entryFilm:0xf3d6d8,exitFilm:0xd5e7f4,dim:0xffffff}
    }
  },
  // A deep green wood in dappled sunlight. The path is a stream in a timber flume,
  // stations are mossy stone and the 3D frames are timber.
  forest:{
    id:'forest',label:'森',
    ui:{
      icon:'#eef8dc',play:'#183010',bracket:'#f4ffe8',
      slot:'#e3f2cf',slotHover:'#d9ff8f',slotHalo:'#0a1a0ecc',
      tag:'#142a19',tagSoft:'#142a19dd',tagEdge:'#5d8a52',shadow:'#081408b0',
      arrowFlash:'#f2ffd2'
    },
    scene:{
      sky:0xfff2c8,ground:0x2c4a22,skyPower:1.15,
      lamps:[[0xfff0c0,3],[0x9dff8a,1.5],[0xffcf7a,1.1]],
      glass:{base:[.2,.5,.42],rim:[.9,1,.78],alpha:.95},
      film:{gain:1.2,rim:[.86,1,.7],alpha:1},
      pattern:{kind:'leaves',tint:[.88,1,.6],strength:.9,size:80},
      station:{shell:[0x2f7a3a,0x3d8a2e,0x2a6e48,0x4a7a2a,0x2f7f5a],accent:[0x9be36b,0xc6f27a,0x8fe39a,0xd8e86a,0x7fe0a6],
        frame:0x3b2614,corner:0x7a5530,spark:0xfff3b0,core:0x1f4a25,coreOpacity:.2},
      seam:0xd8ff9a,band:0xb8e08a,
      pad:{deck:0x4a3220,inner:0x5e4029,line:0x9be36b,hub:0x3b2614,hubLine:0xc6f27a,thread:0x9be36b,
        idle:[0x3d6b2a,0xe8ff9a],busy:0x7fbf4a,hover:0xe8ff9a},
      gate:{frame:0x3b2614,foot:0x4a3220,collar:0x2a1c10,spark:0xfff3b0,corner:0x7a5530,
        entry:0xff6a3d,exit:0xe8ff6a,entryFilm:0x6a2a14,exitFilm:0x4a6a14,dim:0x10200c}
    }
  }
};
const THEME_ORDER=['deep','mono','forest'];
let theme=THEMES.deep;
try{theme=THEMES[localStorage.getItem('hex-theme')]||theme}catch(error){}
document.documentElement.dataset.theme=theme.id;
