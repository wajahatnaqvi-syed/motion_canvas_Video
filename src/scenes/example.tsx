import {Circle, Img, Line, Node, Rect, Txt, makeScene2D} from '@motion-canvas/2d';
import {
  all,
  createRef,
  delay,
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  easeOutExpo,
  linear,
  useScene,
  Vector2,
  waitFor,
} from '@motion-canvas/core';

export default makeScene2D(function* (view) {
  // ── Read variables ──────────────────────────────────────────────────────
  const accent = useScene().variables.get('circleColor', '#D4AF37');
  const topic = useScene().variables.get('topic', 'SYSTEM OVERVIEW')();
  const bgImage = useScene().variables.get('backgroundImage', '')();
  const bgColor = useScene().variables.get('bgColor', '#08090d')();

  let textSlides: string[] = [];
  let bgImages: string[] = [];
  let slideDurations: number[] = [];
  
  try {
    const rawSlides = useScene().variables.get('textSlides', '[]')();
    textSlides = JSON.parse(rawSlides);
    
    const rawBgImages = useScene().variables.get('backgroundImages', '[]')();
    bgImages = JSON.parse(rawBgImages);

    const rawDurations = useScene().variables.get('slideDurations', '[]')();
    slideDurations = JSON.parse(rawDurations);
  } catch {
    textSlides = [];
    bgImages = [];
    slideDurations = [];
  }

  // Log parsed variables (used by render server for completion detection)
  console.log(`[SCENE] slides=${textSlides.length} durations=${JSON.stringify(slideDurations)}`);

  // ── Truncate long topics for per-slide headers ──────────────────────────
  const MAX_HEADER = 50;
  const shortTopic =
    topic.length > MAX_HEADER ? topic.slice(0, MAX_HEADER) + '…' : topic;

  // Dynamic font sizes — must fit inside the intro circle
  // Word count matters more than char count for vertical overflow
  const wordCount = topic.trim().split(/\s+/).length;
  const introFontSize =
    topic.length > 60 ? 42 :
    topic.length > 40 || wordCount > 5 ? 52 :
    topic.length > 25 || wordCount > 3 ? 60 : 76;
  const introLetterSpacing =
    topic.length > 60 ? 4 :
    topic.length > 40 ? 6 :
    topic.length > 25 ? 8 : 12;
  const outroFontSize = topic.length > 60 ? 36 : topic.length > 35 ? 48 : 64;

  // Ring sizes scale up for longer titles to keep text contained
  const ringSize = topic.length > 40 || wordCount > 5 ? 620 : 560;
  const outerRingSize = ringSize + 100;
  const glowSize = ringSize - 20;
  const textWidth = ringSize - 140;

  // ── Background color (user-chosen) ──────────────────────────────────────
  view.fill(bgColor);

  // ── Background images container ─────────────────────────────────────────
  const bgContainer = createRef<Node>();
  view.add(
    <Node ref={bgContainer}>
      <Rect width={1920} height={1080} fill={bgColor} />
    </Node>
  );

  const bgRef = createRef<Img>();
  const overlayRef = createRef<Rect>();

  // Use explicit intro bg, or fall back to first slide background image
  const introBg = bgImage || (bgImages.length > 0 ? bgImages[0] : '');

  if (introBg) {
    bgContainer().add(
      <Img
        ref={bgRef}
        src={introBg}
        width={1920}
        height={1080}
        opacity={0}
      />,
    );

    // Wait for the image to load with a timeout to prevent render stalls
    yield Promise.race([
      bgRef().toPromise(),
      new Promise(resolve => setTimeout(resolve, 8000)),
    ]);
    yield* bgRef().opacity(1, 1, easeOutCubic);
  }

  // ── Overlay removed — show background images clearly ──
  // (overlayRef kept as ref but not added to scene)

  // ── Helper: corner brackets ─────────────────────────────────────────────
  function* cornerBracket(
    parent: Node,
    x: number,
    y: number,
    rot: number,
    len: number,
    col: () => string,
  ) {
    const h = createRef<Line>();
    const v = createRef<Line>();
    parent.add(
      <>
        <Line
          ref={h}
          points={[Vector2.zero, new Vector2(len, 0)]}
          stroke={col}
          lineWidth={2}
          x={x}
          y={y}
          rotation={rot}
          end={0}
        />
        <Line
          ref={v}
          points={[Vector2.zero, new Vector2(0, len)]}
          stroke={col}
          lineWidth={2}
          x={x}
          y={y}
          rotation={rot}
          end={0}
        />
      </>,
    );
    yield* all(h().end(1, 0.4, easeOutExpo), v().end(1, 0.4, easeOutExpo));
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  PERSISTENT DECORATIVE ELEMENTS — floating dots + scan lines
  //  Duration capped to avoid inflating scene length beyond content duration
  // ═════════════════════════════════════════════════════════════════════════
  // Estimate total content duration: intro(3.6) + slides + outro(5.6) + bgImage(1)
  const totalHold = slideDurations.reduce((a, b) => a + b, 0);
  const slideOverhead = textSlides.length * (0.6 + 1.45 + 0.6);
  const decoLifetime = Math.max(20, 1 + 3.6 + slideOverhead + totalHold + 5.6 + 2);

  const decoLayer = createRef<Node>();
  view.add(<Node ref={decoLayer} />);

  // Add floating dots in background
  const dotRefs: ReturnType<typeof createRef<Circle>>[] = [];
  for (let d = 0; d < 12; d++) {
    const dotRef = createRef<Circle>();
    dotRefs.push(dotRef);
    const startX = -900 + Math.random() * 1800;
    const startY = -500 + Math.random() * 1000;
    decoLayer().add(
      <Circle
        ref={dotRef}
        width={3 + Math.random() * 4}
        height={3 + Math.random() * 4}
        fill={() => accent()}
        opacity={0}
        x={startX}
        y={startY}
      />,
    );
    // Float upward — duration matches content length
    yield dotRef().opacity(0.08 + Math.random() * 0.12, 1, easeOutCubic);
    yield dotRef().y(startY - 100 - Math.random() * 200, decoLifetime, linear);
  }

  // Subtle scan line across top
  const scanLine = createRef<Rect>();
  decoLayer().add(
    <Rect
      ref={scanLine}
      width={1920}
      height={1}
      fill={() => accent()}
      opacity={0}
      y={-540}
    />,
  );
  yield scanLine().opacity(0.06, 0.5);
  yield scanLine().y(540, decoLifetime, linear);

  // ═════════════════════════════════════════════════════════════════════════
  //  CINEMATIC INTRO — sleek glass card with accent circle + title
  // ═════════════════════════════════════════════════════════════════════════
  const s1 = createRef<Node>();
  const introOverlay = createRef<Rect>();    // full-screen dark vignette
  const mainRing = createRef<Circle>();      // large centered accent ring
  const outerRing = createRef<Circle>();     // outer decorative ring
  const innerGlow = createRef<Circle>();     // soft filled glow circle
  const titleTxt = createRef<Txt>();
  const subtitleBar = createRef<Rect>();     // thin accent line under title
  const topLabel = createRef<Txt>();         // small label above title

  view.add(
    <Node ref={s1}>
      {/* Full-screen dark overlay for contrast */}
      <Rect
        ref={introOverlay}
        width={1920}
        height={1080}
        fill="rgba(0, 0, 0, 0.6)"
        opacity={0}
      />
      {/* Inner dark fill — solid background inside the ring for readability */}
      <Circle
        ref={innerGlow}
        width={0}
        height={0}
        fill="rgba(0, 0, 0, 0.7)"
        shadowColor="rgba(0,0,0,0.9)"
        shadowBlur={80}
        opacity={0}
      />
      {/* Main accent ring — large, centered, draws in */}
      <Circle
        ref={mainRing}
        width={ringSize}
        height={ringSize}
        stroke={() => accent()}
        lineWidth={2.5}
        startAngle={-90}
        endAngle={-90}
        opacity={0.9}
      />
      {/* Outer decorative ring — larger, thinner */}
      <Circle
        ref={outerRing}
        width={outerRingSize}
        height={outerRingSize}
        stroke={() => accent()}
        lineWidth={1}
        startAngle={90}
        endAngle={90}
        opacity={0.3}
      />
      {/* Small label above title */}
      <Txt
        ref={topLabel}
        text="▸ NOW PRESENTING"
        fontFamily="Inter, sans-serif"
        fontWeight={600}
        fontSize={14}
        letterSpacing={8}
        fill={() => accent()}
        opacity={0}
        y={-(ringSize / 2 - 80)}
      />
      {/* Title — large, centered inside the ring */}
      <Txt
        ref={titleTxt}
        text={topic.toUpperCase()}
        fontFamily="Inter, sans-serif"
        fontWeight={800}
        fontSize={introFontSize}
        letterSpacing={introLetterSpacing}
        fill="#ffffff"
        opacity={0}
        y={0}
        textWrap
        textAlign="center"
        width={textWidth}
        shadowColor="rgba(0,0,0,1)"
        shadowBlur={40}
        shadowOffsetY={3}
      />
      {/* Thin accent line below title */}
      <Rect
        ref={subtitleBar}
        y={ringSize / 2 - 80}
        height={2}
        width={0}
        radius={1}
        fill={() => accent()}
        opacity={0.8}
      />
    </Node>,
  );

  // ── Phase 1: Dark overlay fades in (0.5s) ──
  yield* introOverlay().opacity(1, 0.5, easeOutCubic);

  // ── Phase 2: Rings draw in cinematically (1.2s) ──
  yield* all(
    // Inner dark fill expands to match ring
    innerGlow().width(glowSize, 1.0, easeOutExpo),
    innerGlow().height(glowSize, 1.0, easeOutExpo),
    innerGlow().opacity(1, 0.8, easeOutCubic),
    // Main ring draws a full circle
    mainRing().endAngle(270, 1.2, easeOutExpo),
    // Outer ring draws in opposite direction (counter-spin feel)
    delay(0.2, outerRing().endAngle(-270, 1.4, easeOutExpo)),
  );

  // ── Phase 3: Title & label appear inside ring (0.7s) ──
  yield* all(
    topLabel().opacity(1, 0.5, easeOutCubic),
    topLabel().y(-(ringSize / 2 - 70), 0.5, easeOutCubic),
    delay(0.15, titleTxt().opacity(1, 0.6, easeOutCubic)),
    delay(0.15, titleTxt().y(-10, 0.6, easeOutCubic)),
    delay(0.35, subtitleBar().width(160, 0.5, easeOutExpo)),
  );

  // ── Phase 4: Gentle ring pulse while holding ──
  yield mainRing().lineWidth(3.5, 2, easeInOutCubic);
  yield outerRing().opacity(0.5, 2, easeInOutCubic);

  // Corner brackets
  yield* all(
    ...([
      [-600, -300, 0],
      [600, -300, 90],
      [600, 300, 180],
      [-600, 300, 270],
    ] as const).map(([cx, cy, r]) =>
      cornerBracket(s1(), cx, cy, r, 40, () => accent()),
    ),
  );

  yield* waitFor(2);

  // ═════════════════════════════════════════════════════════════════════════
  //  TEXT SLIDES — dynamic content from API
  //  Slide 1: bottom-center with gentle left-right sway
  //  Slide 2: bottom-right → top, fade up slow
  //  Slide 3: bottom-left → top, fade up slow
  //  Even slides (4,6,…) → right side   Odd slides (5,7,…) → left side
  // ═════════════════════════════════════════════════════════════════════════

  // Card dimensions — compact height, 5% wider than before (680 → 714)
  const CARD_W = 714;
  const CARD_H = 340;
  const CARD_CONTENT_W = 610;

  // Rest positions per slide rule
  function getSlideRest(idx: number): [number, number] {
    if (idx === 0) return [0, 200];            // bottom-center
    if (idx === 1) return [380, -60];           // right, upper area
    if (idx === 2) return [-380, -60];          // left, upper area
    // 3+ alternate: even→right, odd→left
    return idx % 2 === 1 ? [380, -60] : [-380, -60];
  }
  // Entrance positions (where the card starts before animating in)
  function getSlideEnter(idx: number): [number, number] {
    if (idx === 0) return [0, 540];              // from below screen center
    if (idx === 1) return [500, 540];            // from bottom-right
    if (idx === 2) return [-500, 540];           // from bottom-left
    return idx % 2 === 1 ? [500, 540] : [-500, 540];
  }

  let prevNode: ReturnType<typeof createRef<Node>> | null = null;

  for (let i = 0; i < textSlides.length; i++) {
    const slideNode = createRef<Node>();
    const slideCard = createRef<Rect>();
    const bgRef = createRef<Img>();
    const overlayRef = createRef<Rect>();
    const slideNum = createRef<Txt>();
    const slideHeader = createRef<Txt>();
    const slideBar = createRef<Rect>();
    const slideText = createRef<Txt>();
    const slideCounter = createRef<Txt>();
    const progressBar = createRef<Rect>();
    const progressFill = createRef<Rect>();

    const [restX, restY] = getSlideRest(i);
    const [enterX, enterY] = getSlideEnter(i);

    // ── Crossfade background image to match this slide's topic ──
    const slideBgSrc = bgImages[i] || '';
    if (slideBgSrc !== '') {
      const newBgRef = createRef<Img>();
      bgContainer().add(
        <Img
          ref={newBgRef}
          src={slideBgSrc}
          width={1920}
          height={1080}
          opacity={0}
        />,
      );
      yield Promise.race([
        newBgRef().toPromise(),
        new Promise(resolve => setTimeout(resolve, 8000)),
      ]);
      yield* newBgRef().opacity(1, 0.6, easeOutCubic);
    }

    // Compact card — smaller height, 5% wider
    view.add(
      <Node ref={slideNode} opacity={0} x={enterX} y={enterY} scale={0.92}>
        <Rect
          ref={slideCard}
          width={CARD_W}
          height={CARD_H}
          radius={20}
          fill="rgba(8, 8, 16, 0.88)"
          stroke="rgba(255,255,255,0.10)"
          lineWidth={1.5}
          shadowColor="rgba(0,0,0,0.6)"
          shadowBlur={40}
          shadowOffsetY={8}
          clip
        >
          {/* Slide number — top of card */}
          <Txt
            ref={slideNum}
            text={String(i + 1).padStart(2, '0')}
            fontFamily="Inter, sans-serif"
            fontWeight={700}
            fontSize={18}
            letterSpacing={4}
            fill={() => accent()}
            opacity={0.9}
            x={0}
            y={-CARD_H / 2 + 30}
          />
          {/* Hidden header ref */}
          <Txt
            ref={slideHeader}
            text={""}
            fontFamily="Inter, sans-serif"
            fontSize={1}
            opacity={0}
          />
          {/* Accent bar — below slide number */}
          <Rect
            ref={slideBar}
            y={-CARD_H / 2 + 52}
            height={2}
            width={0}
            fill={() => accent()}
            opacity={0.7}
          />
          {/* Slide content text — vertically centered in card */}
          <Txt
            ref={slideText}
            text={textSlides[i]}
            fontFamily="Inter, sans-serif"
            fontWeight={400}
            fontSize={26}
            lineHeight={42}
            fill="#f0f0f8"
            textWrap
            textAlign="center"
            width={CARD_CONTENT_W}
            y={10}
            opacity={0}
          />
          {/* Slide counter (e.g., "1 / 5") */}
          <Txt
            ref={slideCounter}
            text={`${i + 1} / ${textSlides.length}`}
            fontFamily="Inter, sans-serif"
            fontWeight={500}
            fontSize={12}
            fill="rgba(255,255,255,0.25)"
            x={0}
            y={CARD_H / 2 - 20}
            opacity={0}
          />
          {/* Progress bar at bottom of card */}
          <Rect
            ref={progressBar}
            y={CARD_H / 2 - 2}
            x={0}
            width={CARD_W}
            height={2.5}
            fill="rgba(255,255,255,0.06)"
          >
            <Rect
              ref={progressFill}
              width={0}
              height={2.5}
              fill={() => accent()}
              x={-CARD_W / 2}
              opacity={0.5}
            />
          </Rect>
        </Rect>
      </Node>,
    );

    // ── Transition: previous OUT, current IN ──
    const fadeOutTarget = i === 0 ? s1 : prevNode!;

    // Fade-up speed: slide 1 is moderate, 2+ are slow & cinematic
    const enterDuration = i === 0 ? 1.0 : 1.6;

    yield* all(
      // Previous exits — fades out upward
      fadeOutTarget().opacity(0, 1.0, easeInOutCubic),
      fadeOutTarget().y(fadeOutTarget().y() - 150, 1.0, easeInOutCubic),
      fadeOutTarget().scale(0.92, 1.0, easeInOutCubic),
      // Current enters — rises from bottom with slow fade-up
      delay(0.25, slideNode().opacity(1, enterDuration, easeOutCubic)),
      delay(0.25, slideNode().x(restX, enterDuration, easeOutCubic)),
      delay(0.25, slideNode().y(restY, enterDuration, easeOutCubic)),
      delay(0.25, slideNode().scale(1, enterDuration, easeOutCubic)),
    );

    // Reveal card content with staggered animations
    yield* all(
      slideBar().width(100, 0.5, easeOutExpo),
      delay(0.1, slideText().opacity(1, 0.5, easeOutCubic)),
      delay(0.2, slideCounter().opacity(1, 0.3, easeOutCubic)),
    );

    // Hold slide with subtle animation
    const holdDuration = slideDurations[i] ?? 10;
    yield progressFill().width(CARD_W, holdDuration, linear);

    const stepTime = holdDuration / 4;
    const bx = restX;
    const by = restY;

    if (i === 0) {
      // Slide 1: gentle left-right sway (bottom-center)
      yield* all(
        slideNode().x(bx - 30, stepTime, easeInOutCubic),
        slideNode().y(by - 5, stepTime, easeInOutCubic),
      );
      yield* all(
        slideNode().x(bx + 30, stepTime, easeInOutCubic),
        slideNode().y(by + 5, stepTime, easeInOutCubic),
      );
      yield* all(
        slideNode().x(bx - 20, stepTime, easeInOutCubic),
        slideNode().y(by - 3, stepTime, easeInOutCubic),
      );
      yield* all(
        slideNode().x(bx + 10, stepTime, easeInOutCubic),
        slideNode().y(by + 2, stepTime, easeInOutCubic),
      );
    } else {
      // Slides 2+: gentle float (minor vertical drift)
      yield* all(
        slideNode().x(bx + (restX > 0 ? -12 : 12), stepTime, easeInOutCubic),
        slideNode().y(by - 10, stepTime, easeInOutCubic),
      );
      yield* all(
        slideNode().x(bx + (restX > 0 ? 8 : -8), stepTime, easeInOutCubic),
        slideNode().y(by + 8, stepTime, easeInOutCubic),
      );
      yield* all(
        slideNode().x(bx + (restX > 0 ? -6 : 6), stepTime, easeInOutCubic),
        slideNode().y(by - 6, stepTime, easeInOutCubic),
      );
      yield* all(
        slideNode().x(bx + (restX > 0 ? 4 : -4), stepTime, easeInOutCubic),
        slideNode().y(by + 3, stepTime, easeInOutCubic),
      );
    }

    prevNode = slideNode;
  }

  // ═════════════════════════════════════════════════════════════════════════
  //  OUTRO (~2 s)
  // ═════════════════════════════════════════════════════════════════════════
  const outroNode = createRef<Node>();
  const outroRing = createRef<Circle>();
  const outroTitle = createRef<Txt>();
  const outroDivider = createRef<Rect>();
  const outroTagline = createRef<Txt>();

  view.add(
    <Node ref={outroNode} opacity={0}>
      <Circle
        ref={outroRing}
        width={320}
        height={320}
        stroke={() => accent()}
        lineWidth={2}
        startAngle={0}
        endAngle={0}
        y={-30}
      />
      <Txt
      
        ref={outroTitle}
        text={topic.toUpperCase()}
        fontFamily="Inter, sans-serif"
        fontWeight={800}
        fontSize={outroFontSize}
        letterSpacing={8}
        fill="#ffffff"
        y={-30}
        opacity={0}
        scale={0.85}
        textWrap
        textAlign="center"
        width={1400}
      />
      <Rect
        ref={outroDivider}
        y={50}
        height={2}
        width={0}
        fill={() => accent()}
      />
      <Txt
        ref={outroTagline}
        text="POWERED BY AI · MOTION CANVAS"
        fontFamily="Inter, sans-serif"
        fontWeight={500}
        fontSize={18}
        letterSpacing={8}
        fill="#55556a"
        y={90}
        opacity={0}
      />
    </Node>,
  );

  // Transition to outro — last slide fades out, outro appears centered
  const lastTarget = prevNode || s1;

  yield* all(
    lastTarget().scale(0.94, 1.0, easeInOutCubic),
    lastTarget().opacity(0, 1.0, easeInOutCubic),
    lastTarget().y(lastTarget().y() - 120, 1.0, easeInOutCubic),
    delay(0.3, outroNode().opacity(1, 0.7, easeInOutCubic)),
  );

  yield* outroRing().endAngle(360, 0.8, easeOutExpo);

  yield* all(
    outroRing().opacity(0, 0.4, easeOutCubic),
    outroTitle().opacity(1, 0.6, easeOutCubic),
    outroTitle().scale(1, 0.7, easeOutBack),
    delay(0.2, outroDivider().width(300, 0.5, easeOutExpo)),
    delay(0.4, outroTagline().opacity(1, 0.4, easeOutCubic)),
  );

  yield* waitFor(3);

  console.log('[SCENE] Animation complete');
});
