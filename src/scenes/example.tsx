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

  // Dynamic font sizes based on topic length
  const introFontSize = topic.length > 60 ? 48 : topic.length > 35 ? 60 : 82;
  const introLetterSpacing = topic.length > 60 ? 4 : topic.length > 35 ? 8 : 14;
  const outroFontSize = topic.length > 60 ? 36 : topic.length > 35 ? 48 : 64;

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

  if (bgImage) {
    bgContainer().add(
      <>
        <Img
          ref={bgRef}
          src={bgImage}
          width={1920}
          height={1080}
          opacity={0}
        />
      </>,
    );

    // Wait for the image to load with a timeout to prevent render stalls
    yield Promise.race([
      bgRef().toPromise(),
      new Promise(resolve => setTimeout(resolve, 8000)),
    ]);
    yield* bgRef().opacity(1, 1, easeOutCubic);
  }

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
  // Estimate total content duration: intro(3.6) + slides + outro(5.3) + bgImage(1)
  const totalHold = slideDurations.reduce((a, b) => a + b, 0);
  const slideOverhead = textSlides.length * (0.72 + 0.55);
  const decoLifetime = Math.max(20, 1 + 3.6 + slideOverhead + totalHold + 5.3 + 2);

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
  //  SLIDE 1 — CINEMATIC INTRO  (~2.5 s)
  // ═════════════════════════════════════════════════════════════════════════
  const s1 = createRef<Node>();
  const ring = createRef<Circle>();
  const ring2 = createRef<Circle>();
  const titleTxt = createRef<Txt>();
  const accentBar = createRef<Rect>();
  const subtitleTxt = createRef<Txt>();

  view.add(
    <Node ref={s1}>
      {/* Spinning decorative ring */}
      <Circle
        ref={ring}
        width={520}
        height={520}
        stroke={() => accent()}
        lineWidth={1.5}
        startAngle={0}
        endAngle={0}
        opacity={0.25}
      />
      {/* Second ring — counter-rotating */}
      <Circle
        ref={ring2}
        width={580}
        height={580}
        stroke={() => accent()}
        lineWidth={0.8}
        startAngle={0}
        endAngle={0}
        opacity={0.1}
      />
      {/* Title — dynamic from topic */}
      <Txt
        ref={titleTxt}
        text={topic.toUpperCase()}
        fontFamily="Inter, sans-serif"
        fontWeight={800}
        fontSize={introFontSize}
        letterSpacing={introLetterSpacing}
        fill="#ffffff"
        opacity={0}
        y={-10}
        textWrap
        textAlign="center"
        width={1400}
      />
      {/* Accent bar */}
      <Rect
        ref={accentBar}
        y={70}
        height={3}
        width={0}
        radius={2}
        fill={() => accent()}
      />
      {/* Subtitle */}
      <Txt
        ref={subtitleTxt}
        text="AI GENERATED PRESENTATION"
        fontFamily="Inter, sans-serif"
        fontWeight={400}
        fontSize={22}
        letterSpacing={6}
        fill="#666670"
        opacity={0}
        y={110}
      />
    </Node>,
  );

  // Ring draws in while spinning
  yield ring().rotation(360, 4, linear);
  yield ring2().rotation(-360, 6, linear);
  yield ring2().endAngle(360, 1.5, easeOutExpo);
  yield* all(
    ring().endAngle(270, 1.2, easeOutExpo),
    delay(0.15, titleTxt().opacity(1, 0.7, easeOutCubic)),
    delay(0.15, titleTxt().y(-20, 0.7, easeOutCubic)),
    delay(0.35, accentBar().width(440, 0.6, easeOutExpo)),
    delay(0.55, subtitleTxt().opacity(1, 0.5, easeOutCubic)),
  );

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
  //  Slides alternate between small left-to-right and right-to-left
  //  horizontal transitions for a clean, consistent feel.
  // ═════════════════════════════════════════════════════════════════════════

  // Direction presets: [enterX, enterY, exitX, exitY]
  // Only horizontal movement — small offsets for subtle, polished transitions
  const slideDirections: [number, number, number, number][] = [
    [ 200,   0, -200,    0],  // enter from RIGHT,  exit to LEFT
    [-200,   0,  200,    0],  // enter from LEFT,   exit to RIGHT
  ];

  // Subtle rotation per direction to add depth
  const slideRotations: [number, number][] = [
    [ 2, -2],   // enter tilted right, exit tilted left
    [-2,  2],   // enter tilted left, exit tilted right
  ];

  // Scale variations for entrance
  const slideScales: [number, number][] = [
    [0.95, 0.95],  // enter slightly small, exit slightly small
    [0.95, 0.95],
  ];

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

    // Pick direction for this slide
    const dirIdx = i % slideDirections.length;
    const [enterX, enterY, exitX, exitY] = slideDirections[dirIdx];
    const [enterRot, exitRot] = slideRotations[dirIdx];
    const [enterScale, exitScale] = slideScales[dirIdx];

    // ── Crossfade background image to match this slide's topic ──
    // Each slide gets its own background from bgImages[]. The image layers
    // stack in bgContainer — new one fades in on top. This ensures the
    // background visually changes to match each slide's content.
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
      // Wait for the image to load with a timeout to prevent render stalls
      yield Promise.race([
        newBgRef().toPromise(),
        new Promise(resolve => setTimeout(resolve, 8000)),
      ]);
      yield* newBgRef().opacity(1, 0.6, easeOutCubic);
    }

    view.add(
      <Node ref={slideNode} opacity={0} x={enterX} y={enterY} rotation={enterRot} scale={enterScale}>
        <Rect
          ref={slideCard}
          width={1050}
          height={250}
          radius={14}
          fill="rgba(17, 17, 24, 0.50)"
          stroke="rgba(255,255,255,0.08)"
          lineWidth={1}
          shadowColor="rgba(0,0,0,0.35)"
          shadowBlur={30}
          shadowOffsetY={6}
          clip
        >
          {/* Slide number — large watermark */}
          <Txt
            ref={slideNum}
            text={String(i + 1).padStart(2, '0')}
            fontFamily="Inter, sans-serif"
            fontWeight={800}
            fontSize={42}
            fill={() => accent()}
            opacity={0.08}
            x={-470}
            y={-90}
          />
          {/* Topic header — constrained inside card */}
          <Txt
            ref={slideHeader}
            text={shortTopic.toUpperCase()}
            fontFamily="Inter, sans-serif"
            fontWeight={600}
            fontSize={12}
            letterSpacing={3}
            fill={() => accent()}
            y={-95}
            opacity={0}
            textWrap
            textAlign="center"
            width={850}
          />
          {/* Accent bar */}
          <Rect
            ref={slideBar}
            y={-78}
            height={2}
            width={0}
            fill={() => accent()}
          />
          {/* Slide content text */}
          <Txt
            ref={slideText}
            text={textSlides[i]}
            fontFamily="Inter, sans-serif"
            fontWeight={400}
            fontSize={36}
            lineHeight={52}
            fill="#e0e0ee"
            textWrap
            textAlign="center"
            width={900}
            y={15}
            opacity={0}
          />
          {/* Slide counter (e.g., "3 / 10") */}
          <Txt
            ref={slideCounter}
            text={`${i + 1} / ${textSlides.length}`}
            fontFamily="Inter, sans-serif"
            fontWeight={500}
            fontSize={11}
            fill="rgba(255,255,255,0.25)"
            x={470}
            y={100}
            opacity={0}
          />
          {/* Progress bar at bottom of card */}
          <Rect
            ref={progressBar}
            y={118}
            x={0}
            width={1050}
            height={2}
            fill="rgba(255,255,255,0.05)"
          >
            <Rect
              ref={progressFill}
              width={0}
              height={2}
              fill={() => accent()}
              x={-525}
              opacity={0.5}
            />
          </Rect>
        </Rect>
      </Node>,
    );

    // ── Determine exit direction for previous slide ──
    // Previous slide exits in its own exit direction
    const fadeOutTarget = i === 0 ? s1 : prevNode!;

    // For the intro slide (s1), just fade up. For content slides, use their exit direction.
    const prevDirIdx = (i - 1) % slideDirections.length;
    const [, , prevExitX, prevExitY] = i === 0
      ? [0, 0, 0, -60]  // intro exits upward
      : slideDirections[prevDirIdx];
    const prevExitRot = i === 0 ? 0 : slideRotations[prevDirIdx][1];
    const prevExitScale = i === 0 ? 0.94 : slideScales[prevDirIdx][1];

    // ── Transition: previous slides OUT, current slides IN ──
    yield* all(
      // Previous slide exits
      fadeOutTarget().opacity(0, 0.55, easeInOutCubic),
      fadeOutTarget().x(prevExitX, 0.55, easeInOutCubic),
      fadeOutTarget().y(prevExitY, 0.55, easeInOutCubic),
      fadeOutTarget().rotation(prevExitRot, 0.55, easeInOutCubic),
      fadeOutTarget().scale(prevExitScale, 0.55, easeInOutCubic),
      // Current slide enters — card sits in lower third so background image is visible
      delay(0.12, slideNode().opacity(1, 0.55, easeOutCubic)),
      delay(0.12, slideNode().x(0, 0.6, easeOutCubic)),
      delay(0.12, slideNode().y(320, 0.6, easeOutCubic)),
      delay(0.12, slideNode().rotation(0, 0.6, easeOutCubic)),
      delay(0.12, slideNode().scale(1, 0.6, easeOutBack)),
      // Background image removed — solid background only
    );

    // Reveal card content with staggered animations
    yield* all(
      slideHeader().opacity(1, 0.4, easeOutCubic),
      slideBar().width(120, 0.5, easeOutExpo),
      delay(0.15, slideText().opacity(1, 0.4, easeOutCubic)),
      delay(0.25, slideCounter().opacity(1, 0.3, easeOutCubic)),
    );

    // Hold slide — gentle left/right sway so the card feels alive
    const holdDuration = slideDurations[i] ?? 10;
    // Alternate drift direction per slide: odd slides drift right, even drift left
    const driftX = i % 2 === 0 ? 60 : -60;

    yield* all(
      waitFor(holdDuration),
      slideCard().x(driftX, holdDuration * 0.5, easeInOutCubic),
      slideCard().y(8, holdDuration * 0.5, easeInOutCubic),
      slideCard().scale(1.01, holdDuration, linear),
      progressFill().width(1050, holdDuration, linear),
    );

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

  // Transition to outro — last slide exits with its direction, outro scales in
  const lastTarget = prevNode || s1;
  const lastDirIdx = prevNode ? ((textSlides.length - 1) % slideDirections.length) : -1;
  const lastExitX = lastDirIdx >= 0 ? slideDirections[lastDirIdx][2] : 0;
  const lastExitY = lastDirIdx >= 0 ? slideDirections[lastDirIdx][3] : -60;

  yield* all(
    lastTarget().scale(0.92, 0.6, easeInOutCubic),
    lastTarget().opacity(0, 0.6, easeInOutCubic),
    lastTarget().x(lastExitX, 0.6, easeInOutCubic),
    lastTarget().y(lastExitY, 0.6, easeInOutCubic),
    delay(0.2, outroNode().opacity(1, 0.5, easeInOutCubic)),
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
