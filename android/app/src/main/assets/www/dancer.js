// Original stage dancer. The same rig is used in the song picker and on the highway.
// Local coordinates span y = 0..240. One dance phrase lasts eight beats.
(function (RM) {
  'use strict';

  const paths = new Map();
  const ink = '#251541', skin = '#ffe2ce', shadow = '#f6989b';
  const violet = '#784dff', hot = '#ff4a97', ice = '#65fff6', white = '#fffaff';
  const { sin, cos, PI } = Math;

  RM.drawDancer = function (ctx, x, top, height, beat, fever) {
    const accent = fever ? '#ffdd45' : ice;
    const phase = PI * beat;
    const sway = sin(phase);
    const bounce = (1 + cos(2 * phase)) / 2;
    const step = cos(phase);
    const lift = sin(phase / 4);
    const hipX = 9 * sway;
    const hipY = 128 + 6 * bounce;
    const lean = 0.13 * sway - 0.09 * lift;

    function shape(d, fill, stroke = ink, width = 1.7) {
      if (!paths.has(d)) paths.set(d, new Path2D(d));
      const path = paths.get(d);
      if (fill) { ctx.fillStyle = fill; ctx.fill(path); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(path); }
    }
    function oval(cx, cy, rx, ry, fill) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
    }
    function line(ax, ay, bx, by, width, color) {
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke();
    }
    function joint(dx, dy, angle, draw) {
      ctx.save();
      ctx.translate(dx, dy);
      ctx.rotate(angle);
      draw();
      ctx.restore();
    }
    function gradient(y1, y2, start, end) {
      const g = ctx.createLinearGradient(0, y1, 0, y2);
      g.addColorStop(0, start);
      g.addColorStop(1, end);
      return g;
    }

    ctx.save();
    ctx.translate(x, top);
    ctx.scale(height / 240, height / 240);
    ctx.lineJoin = ctx.lineCap = 'round';
    oval(0, 229, 58, 7, '#14083499');
    oval(0, 228, 51, 4, accent);
    oval(0, 227, 48, 3, '#49348a');

    // Alternating toe taps, with the supporting foot planted on the stage.
    for (const side of [-1, 1]) {
      const kick = Math.max(0, side * sway) ** 2;
      const ankleX = side * (24 + 10 * kick + 6 * lift);
      const ankleY = 215 - kick * (16 + 9 * lift);
      const kneeX = side * (17 - 8 * kick) + 10 * step;
      const kneeY = (hipY + ankleY) / 2 - kick * 5;
      const thigh = hipX + side * 10;
      line(thigh, hipY, kneeX, kneeY, 18, ink);
      line(thigh, hipY, kneeX, kneeY, 15, skin);
      const sockX = thigh * 0.45 + kneeX * 0.55;
      const sockY = hipY * 0.45 + kneeY * 0.55;
      line(sockX, sockY, kneeX, kneeY, 18, ink);
      line(kneeX, kneeY, ankleX, ankleY, 15, ink);
      line(kneeX, kneeY, ankleX, ankleY, 11, '#554191');
      line(sockX, sockY, kneeX, kneeY, 14, '#4c347b');
      line(sockX - 7, sockY + 1, sockX + 7, sockY - 1, 3, side > 0 ? accent : hot);
      line(kneeX - 3, kneeY, ankleX - 3, ankleY, 2, '#998cff');
      joint(ankleX, ankleY, side * kick * 0.5, () => {
        ctx.scale(side, 1);
        shape('M-9 -11 L9 -9 L8 0 Q22 4 19 11 L-10 11Z', white);
        shape('M-9 -4 L8 -3 L8 1 L-2 6 L-9 5Z', hot, null);
        line(-8, 9, 17, 9, 3, violet);
      });
    }

    joint(hipX, hipY, lean, () => {
      // Hair follows the previous beat, slightly behind the shoulders.
      joint(14, -100, -0.45 + sin(phase - 0.7) * 0.38, () => {
        shape('M-8 3 C12 -24 38 3 30 30 S26 65 42 67 Q25 78 13 60 L19 75 Q0 66 2 36 Q9 12 -8 3Z',
          gradient(0, 71, '#503599', hot));
        shape('M8 3 Q28 9 20 36 Q18 47 28 59 Q12 49 14 31 Q19 11 8 3', '#bc81ff', null);
      });
      shape('M-25 -87 Q-36 -50 -18 -39 L-20 -56 Q-9 -41 21 -42 L14 -80Z', '#53318b');

      // Upper arms, forearms and wrists move separately through the phrase.
      for (const side of [-1, 1]) {
        const wave = (1 + side * lift) / 2;
        const reach = 0.5 + 1.55 * wave + 0.38 * step + (fever ? 0.28 : 0);
        joint(15 * side, -47, -side * reach, () => {
          line(0, 0, 0, 26, 20, ink);
          line(0, 0, 0, 26, 16, white);
          line(5, 3, 5, 23, 4, '#92adfe');
          line(-7, 13, 7, 13, 4, violet);
          joint(0, 26, -side * (1.65 - 0.83 * wave + 0.4 * sway), () => {
            line(0, 0, 0, 23, 20, ink);
            line(0, 0, 0, 23, 16, white);
            line(0, 0, 0, 13, 15, '#b7c5ff');
            line(-7, 18, 7, 18, 5, hot);
            line(-7, 24, 7, 24, 5, ink);
            joint(0, 28, 0.38 * step, () => {
              oval(0, 3, 6, 7, ink);
              oval(0, 3, 5, 6, skin);
              line(-3, 5, -4, 14, 3, skin);
              line(1, 5, 3, 12, 3, skin);
              line(-4, -2, 4, -2, 3, accent);
            });
          });
        });
      }

      // Short stage jacket, metallic pleats and belt.
      shape('M-7 -67 L-6 -56 L-18 -50 L-12 -22 L-15 -3 L15 -3 L12 -22 L18 -50 L6 -56 L7 -67Z', skin);
      line(-6, -57, 6, -57, 4, ink);
      shape('M-17 -47 Q0 -41 17 -47 L12 -17 Q0 -13 -12 -17Z', '#30214f');
      shape('M-16 -42 L0 -31 L16 -42 L14 -36 L0 -24 L-14 -36Z', accent, null);
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.scale(side, 1);
        shape('M6 -54 Q24 -58 21 -38 L18 -25 L23 -15 L12 -11 L8 -39Z', white);
        shape('M7 -54 L19 -55 L14 -47 L19 -43 L9 -32Z', violet);
        line(13, -17, 19, -19, 3, hot);
        ctx.restore();
      }
      joint(0, -6, -lean * 1.7, () => {
        shape('M-15 -3 L15 -3 Q21 10 29 18 Q0 29 -29 18Z', gradient(0, 22, '#302055', violet));
        shape('M-16 0 L-22 18 L-11 19 L-8 0 M3 1 L5 21 L15 20 L10 0', '#af92ff', null);
        shape('M-27 16 Q0 26 27 16', null, accent, 3);
        line(-15, -2, 15, -2, 7, ink);
        line(-3, -2, 3, -2, 5, '#ffe366');
      });

      joint(0, -79, -lean * 1.45 + step * 0.07, () => {
        const hair = gradient(-33, 18, '#9675ff', '#452071');
        shape('M-23 12 C-39 -40 24 -44 25 -8 Q28 15 19 22 L-20 21Z', hair);
        shape('M-20 -6 Q-23 18 0 23 Q23 18 20 -6 L14 -18 L-12 -21Z', skin);
        for (const side of [-1, 1]) {
          ctx.save();
          ctx.scale(side, 1);
          oval(13, 10, 5, 2, '#ffa3a7');
          if ((beat % 8 + 8) % 8 > 7.7 || (fever && side === 1 && step > 0.7)) {
            shape('M4 5 Q10 0 15 5', null, ink, 2.6);
          } else {
            oval(9, 4, 5.6, 7.2, white);
            oval(9, 4, 4.4, 6.3, ink);
            oval(9, 7, 3.4, 2.4, '#ad68ff');
            oval(8, 1, 1.7, 1.8, white);
            shape('M3 1 Q8 -5 14 -1 L18 -3 L15 2 Q9 -1 3 2', ink, null);
          }
          oval(23, 3, 6, 10, ink);
          oval(24, 3, 4, 8, hot);
          line(25, 0, 25, 5, 2.5, accent);
          ctx.restore();
        }
        shape('M-4 13 Q0 15 4 13 Q1 21 -4 13', '#ff6479', '#a33961', 1);
        shape('M-22 13 Q-35 -22 -10 -28 C15 -38 29 -19 21 13 L16 -9 Q6 -9 1 -18 Q2 -9 8 -6 Q-5 -7 -9 -15 Q-11 -6 -17 -4 L-18 16Z', hair);
        shape('M-20 -13 Q-9 -29 7 -23 Q-7 -23 -20 -13', '#e6d5ff', null);
        shape('M15 -29 L18 -22 L26 -21 L20 -16 L21 -9 L15 -13 L8 -9 L10 -16 L4 -21 L12 -22Z', '#ffe778');
      });
    });
    ctx.restore();
  };
})(window.RM);
