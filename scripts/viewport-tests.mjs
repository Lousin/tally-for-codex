import assert from 'node:assert/strict';
import { build } from 'esbuild';

// Use the same source as the embedded app, including on versions of Node
// without native TypeScript imports.
const built = await build({entryPoints:['src/app/viewport.ts'], bundle:true, write:false, format:'esm'});
const { viewportInsets: insets } = await import('data:text/javascript;base64,' +
  Buffer.from(built.outputFiles[0].contents).toString('base64'));
const none = {left:0,right:0,top:0,bottom:0};
const bar = {x:159,y:758,width:560,height:44};
const area = (rects, safe={}, global=true) => insets(891,820,safe,rects,global);

assert.deepEqual(area([bar]), {...none,bottom:72});
assert.deepEqual(area([bar],{top:12,bottom:20,left:5,right:6}), {top:12,bottom:72,left:5,right:6});
assert.deepEqual(area([bar],{bottom:110}), {...none,bottom:110});
assert.deepEqual(area([{...bar,y:658.5,height:144}]), {...none,bottom:172});
assert.deepEqual(area([{...bar,y:15}]), {...none,top:69});
assert.deepEqual(area([bar,{...bar,y:15},{...bar,y:740}]), {...none,top:69,bottom:90});
assert.deepEqual(area([{...bar,y:-25},{...bar,y:812}]), {...none,top:29,bottom:18});
assert.deepEqual(area([{...bar,x:-580},{...bar,x:900},{...bar,y:821},{...bar,y:-44}]), none);
assert.deepEqual(area([{...bar,x:-555}], {left:10}), {...none,left:10});
assert.deepEqual(area([], {top:8,bottom:24}), {...none,top:8,bottom:24});
assert.deepEqual(area(undefined), {...none,bottom:96});
assert.deepEqual(area(undefined,{},false), none);
assert.deepEqual(area([null,{},bar,{...bar,y:NaN},{...bar,width:-1}]), {...none,bottom:72});
assert.deepEqual(area([null],{top:-4,bottom:NaN}), {...none,bottom:96});
assert.deepEqual(insets(360,300,{},undefined,true), {...none,bottom:75});

// Horizontal bounds, keyboard-sized occlusions, and near-bottom positions.
let checks = 0;
for (const width of [320,375,768,891,1280,1920]) {
  for (const height of [320,480,620,820,1080]) {
    for (const h of [44,96,174,220]) {
      for (const y of [0,22,height/3,height-h-16,height-5]) {
        const rect = {x:width/5,y,width:width*0.6,height:h};
        const b = insets(width,height,{top:8,bottom:2},[rect],true);
        assert.ok(b.top >= 8 && b.bottom >= 2 && b.top+b.bottom < height);
        assert.ok(height-b.bottom <= rect.y-10 || b.top >= rect.y+h+10);
        checks++;
      }
    }
  }
}
console.log('Viewport insets passed, including',checks,'size and position combinations.');
