/**
 * High-fidelity Canvas 2D rendering engine for procedure visuals.
 *
 * Rules:
 * - Screenshot corners: always straight square corners (no rounded corners, no drop shadow).
 * - Screenshot border: MUST ALWAYS have a 1px border of color #25465F.
 * - Step Badge (Pastille): MUST be a 20x20px square with 5px rounded corners,
 *   must NOT be cut by the rectangle, strictly without contour/border,
 *   and drawn at the absolute FOREGROUND (premier plan).
 * - Blue Mask shape: MUST be color #25465F.
 * - High-efficiency Blur: powerful frosted / downsampled blur guaranteeing complete anonymization.
 * - Visual Hover feedback: intuitive, ergonomic highlighting so users clearly see which zone is targeted.
 * - Preview Mode: displays exactly what the final exported PNG will look like.
 */

import { 
  FocusZone, 
  LoadedImage, 
  ResizeHandle, 
  SmartGuide, 
  GlobalStyleSettings,
  AnnotationArrow,
  UserGuide,
  BlurZone,
  MaskShape,
  TriangleShape,
  CalloutVignette
} from '../types';

export const BASE_COLOR = '#25465F'; // Corporate navy cyan #25465F
export const DEFAULT_WORKSPACE_WIDTH = 260; // Default workspace width in px (260px)
export const MIN_WORKSPACE_WIDTH = 240;
export const MAX_WORKSPACE_WIDTH = 500; // Cap at 500px max per requirement

// Cache for custom HTMLImageElements keyed by dataUrl so Undo/Redo snapshots remain synchronous
const cachedImageElements = new Map<string, HTMLImageElement>();

function resolveCachedImageElement(dataUrl?: string, maybeElement?: unknown): HTMLImageElement | null {
  if (
    maybeElement &&
    typeof HTMLImageElement !== 'undefined' &&
    maybeElement instanceof HTMLImageElement &&
    maybeElement.complete &&
    maybeElement.naturalWidth > 0
  ) {
    if (dataUrl) cachedImageElements.set(dataUrl, maybeElement);
    return maybeElement;
  }
  if (!dataUrl) return null;
  const cached = cachedImageElements.get(dataUrl);
  if (cached) {
    return cached.complete && cached.naturalWidth > 0 ? cached : null;
  }
  if (typeof Image !== 'undefined') {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = dataUrl;
    cachedImageElements.set(dataUrl, img);
    return img.complete && img.naturalWidth > 0 ? img : null;
  }
  return null;
}

export interface RenderOptions {
  interactive?: boolean;
  selectedFocusId?: string | null;
  selectedFocusIds?: string[];
  hoveredFocusId?: string | null;
  hoveredHandle?: ResizeHandle | null;
  internalFramingFocusId?: string | null;
  smartGuides?: SmartGuide[];
  userGuides?: UserGuide[];
  arrows?: AnnotationArrow[];
  globalStyles?: Partial<GlobalStyleSettings>;
  showGuides?: boolean;
  showRulers?: boolean;
  skipClear?: boolean;
  blurZones?: BlurZone[];
  selectedBlurId?: string | null;
  selectedBlurIds?: string[];
  hoveredBlurId?: string | null;
  maskShapes?: MaskShape[];
  selectedMaskId?: string | null;
  selectedMaskIds?: string[];
  hoveredMaskId?: string | null;
  triangles?: TriangleShape[];
  selectedTriangleId?: string | null;
  selectedTriangleIds?: string[];
  hoveredTriangleId?: string | null;
  calloutVignette?: CalloutVignette | null;
  selectedCalloutPart?: 'source' | 'vignette' | null;
  hoveredCalloutPart?: 'source' | 'vignette' | null;
  previewMode?: boolean;
  marqueeRect?: { x: number; y: number; width: number; height: number } | null;
  hoveredRotationCorner?: { type: 'mask' | 'triangle'; id: string; corner: string } | null;
  isRotating?: boolean;
}

/**
 * Calculates the stable composition dimensions for the workspace.
 * - Screenshot size: resized homothetically to max 180px width and max 390px height.
 * - Workspace width: configurable up to 500px max (default: 440px).
 * - Screenshot stays centered horizontally and vertically inside the workspace.
 */
export function calculateCompositionBounds(
  image: LoadedImage | null,
  _focuses?: FocusZone[],
  workspaceWidth = DEFAULT_WORKSPACE_WIDTH,
  calloutVignette?: CalloutVignette | null
): {
  canvasWidth: number;
  canvasHeight: number;
  bgX: number;
  bgY: number;
  bgWidth: number;
  bgHeight: number;
  scale: number;
} {
  const origW = image ? image.originalWidth : 180;
  const origH = image ? image.originalHeight : 390;

  // Screenshot resizes to 180px max width and 390px max height, homothetically
  const maxW = 180;
  const maxH = 390;
  const bgScale = Math.min(maxW / origW, maxH / origH);
  const bgWidth = Math.round(origW * bgScale);
  const bgHeight = Math.round(origH * bgScale);

  const canvasHeight = Math.min(500, Math.max(420, bgHeight + 40));
  const bgY = Math.round((canvasHeight - bgHeight) / 2);

  // When Callout mode is chosen:
  // "la largeur doit comprendre la vignette et le screenshot ensemble avec une marge de sécurité de 15px à gauche et à droite."
  if (calloutVignette && calloutVignette.enabled) {
    const margin = 15; // 15px safety margin on left and right
    const vigW = calloutVignette.width || 100;
    const gap = calloutVignette.gap ?? 5; // 5px gap between vignette and screenshot
    const canvasWidth = margin + vigW + gap + bgWidth + margin;
    const bgX = margin + vigW + gap;

    return {
      canvasWidth,
      canvasHeight,
      bgX,
      bgY,
      bgWidth,
      bgHeight,
      scale: bgScale,
    };
  }

  const canvasWidth = Math.min(MAX_WORKSPACE_WIDTH, Math.max(MIN_WORKSPACE_WIDTH, Math.round(workspaceWidth || DEFAULT_WORKSPACE_WIDTH)));
  const bgX = Math.round((canvasWidth - bgWidth) / 2);

  return {
    canvasWidth,
    canvasHeight,
    bgX,
    bgY,
    bgWidth,
    bgHeight,
    scale: bgScale,
  };
}

/**
 * Calculates tight bounding box around the active visual elements for clean PNG export
 */
export function calculateExportBounds(
  image: LoadedImage | null,
  focuses: FocusZone[],
  arrows: AnnotationArrow[] = [],
  padding = 16,
  workspaceWidth = DEFAULT_WORKSPACE_WIDTH,
  blurZones: BlurZone[] = [],
  maskShapes: MaskShape[] = [],
  triangles: TriangleShape[] = [],
  calloutVignette?: CalloutVignette | null
): {
  exportWidth: number;
  exportHeight: number;
  offsetX: number;
  offsetY: number;
} {
  const isCalloutMode = Boolean(calloutVignette && calloutVignette.enabled);

  // In Callout mode: width strictly encompasses vignette and screenshot with 15px safety margins
  if (isCalloutMode && calloutVignette) {
    const { canvasWidth, bgX, bgY, bgWidth, bgHeight } = calculateCompositionBounds(
      image,
      focuses,
      workspaceWidth,
      calloutVignette
    );

    const vigW = calloutVignette.width || 100;
    const vigH = calloutVignette.height || vigW;
    // La vignette est placée et fixe à 5px au-dessus du bord inférieur du screenshot
    const vigY = bgY + bgHeight - vigH - 5;
    const shadowDist = (calloutVignette.showShadow !== false) ? (calloutVignette.shadowDistance ?? calloutVignette.shadowOffsetY ?? 5) : 0;
    const shadowBlur = (calloutVignette.showShadow !== false) ? (calloutVignette.shadowBlur ?? calloutVignette.shadowSize ?? 2) : 0;

    const minY = Math.min(vigY, bgY) - 15;
    const maxY = Math.max(vigY + vigH + shadowDist + shadowBlur, bgY + bgHeight) + 15;

    return {
      exportWidth: canvasWidth,
      exportHeight: Math.max(60, Math.round(maxY - minY)),
      offsetX: 0,
      offsetY: Math.round(-minY),
    };
  }

  const { bgX, bgY, bgWidth, bgHeight } = calculateCompositionBounds(image, focuses, workspaceWidth, calloutVignette);

  let minX = bgX;
  let maxX = bgX + bgWidth;
  let minY = bgY;
  let maxY = bgY + bgHeight;

  // Account for Callout Vignette placed at gap (default 5px) to the left of the screen
  if (calloutVignette && calloutVignette.enabled) {
    const gap = calloutVignette.gap ?? 5;
    const vigW = calloutVignette.width || 100;
    const vigH = calloutVignette.height || vigW;
    const vigX = bgX - gap - vigW;
    const vigY = calloutVignette.offsetY;

    minX = Math.min(minX, vigX - 10);
    maxX = Math.max(maxX, vigX + vigW + 10);
    minY = Math.min(minY, vigY - 5);
    maxY = Math.max(maxY, vigY + vigH + 15);
  }

  focuses.forEach((f) => {
    minX = Math.min(minX, f.x);
    maxX = Math.max(maxX, f.x + f.width);
    minY = Math.min(minY, f.y);
    maxY = Math.max(maxY, f.y + f.height);

    // Also account for 20x20 step badge: centered on screen border, 15px exceeding above focus zone (5px overlapping top)
    if (f.showStepBadge !== false && f.stepNumber !== undefined) {
      const num = f.stepNumber || 1;
      const alignLeft = f.badgePosition === 'left' ? true : f.badgePosition === 'right' ? false : (num % 2 !== 0);
      const badgeX = alignLeft ? bgX - 10 : bgX + bgWidth - 10;
      const badgeY = f.y - 15;
      minX = Math.min(minX, badgeX);
      maxX = Math.max(maxX, badgeX + 20);
      minY = Math.min(minY, badgeY);
      maxY = Math.max(maxY, badgeY + 20);
    }
  });

  arrows.forEach((a) => {
    if (!a.visible) return;
    minX = Math.min(minX, a.startX, a.endX);
    maxX = Math.max(maxX, a.startX, a.endX);
    minY = Math.min(minY, a.startY, a.endY);
    maxY = Math.max(maxY, a.startY, a.endY);
  });

  blurZones.forEach((b) => {
    minX = Math.min(minX, b.x);
    maxX = Math.max(maxX, b.x + b.width);
    minY = Math.min(minY, b.y);
    maxY = Math.max(maxY, b.y + b.height);
  });

  maskShapes.forEach((m) => {
    if (m.multiplier?.enabled) {
      const cols = Math.max(1, m.multiplier.cols || 4);
      const rows = Math.max(1, m.multiplier.rows || 1);
      const gapX = m.multiplier.gapX ?? 10;
      const gapY = m.multiplier.gapY ?? 10;
      const totalW = cols * m.width + (cols - 1) * gapX;
      const totalH = rows * m.height + (rows - 1) * gapY;
      minX = Math.min(minX, m.x);
      maxX = Math.max(maxX, m.x + totalW);
      minY = Math.min(minY, m.y);
      maxY = Math.max(maxY, m.y + totalH);
    } else {
      minX = Math.min(minX, m.x);
      maxX = Math.max(maxX, m.x + m.width);
      minY = Math.min(minY, m.y);
      maxY = Math.max(maxY, m.y + m.height);
    }
  });

  triangles.forEach((t) => {
    minX = Math.min(minX, t.x);
    maxX = Math.max(maxX, t.x + t.width);
    minY = Math.min(minY, t.y);
    maxY = Math.max(maxY, t.y + t.height);
  });

  const exportWidth = Math.max(60, Math.round(maxX - minX + padding * 2));
  const exportHeight = Math.max(60, Math.round(maxY - minY + padding * 2));
  const offsetX = Math.round(-minX + padding);
  const offsetY = Math.round(-minY + padding);

  return {
    exportWidth,
    exportHeight,
    offsetX,
    offsetY,
  };
}

/**
 * Draws the visual composition onto any CanvasRenderingContext2D.
 */
export function drawComposition(
  ctx: CanvasRenderingContext2D,
  image: LoadedImage | null,
  focuses: FocusZone[],
  options: RenderOptions = {}
) {
  const { 
    interactive = false, 
    selectedFocusId = null, 
    selectedFocusIds = [],
    hoveredFocusId = null,
    internalFramingFocusId = null,
    smartGuides = [],
    userGuides = [],
    globalStyles = {},
    showGuides = true,
    showRulers = true,
    skipClear = false,
    blurZones = [],
    selectedBlurId = null,
    selectedBlurIds = [],
    hoveredBlurId = null,
    maskShapes = [],
    selectedMaskId = null,
    selectedMaskIds = [],
    hoveredMaskId = null,
    triangles = [],
    selectedTriangleId = null,
    selectedTriangleIds = [],
    hoveredTriangleId = null,
    calloutVignette = null,
    selectedCalloutPart = null,
    hoveredCalloutPart = null,
    marqueeRect = null,
    hoveredRotationCorner = null,
  } = options;

  if (!skipClear) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.restore();
  }

  if (!image) return;

  const workspaceWidth = globalStyles.workspaceWidth || DEFAULT_WORKSPACE_WIDTH;
  const isCalloutMode = Boolean(calloutVignette && calloutVignette.enabled);
  const { canvasWidth, canvasHeight, bgX, bgY, bgWidth, bgHeight, scale } = calculateCompositionBounds(image, focuses, workspaceWidth, calloutVignette);

  // 1. Draw base screenshot non-destructively with STRAIGHT SQUARE CORNERS (no rounded corners, no shadow)
  ctx.save();
  ctx.beginPath();
  ctx.rect(bgX, bgY, bgWidth, bgHeight);
  ctx.clip();
  drawImageHighQualityDownscale(ctx, image.element, bgX, bgY, bgWidth, bgHeight);

  // 2. Apply blue tint (#25465F at 50% opacity by default)
  // When Callout option is chosen, the background tint disappears!
  if (!isCalloutMode) {
    const tintColor = globalStyles.bgTintColor || BASE_COLOR;
    const tintOpacity = globalStyles.bgTintOpacity ?? 0.50;
    if (tintOpacity > 0) {
      ctx.fillStyle = hexToRgba(tintColor, tintOpacity);
      ctx.fillRect(bgX, bgY, bgWidth, bgHeight);
    }
  }
  ctx.restore();

  // 3. Draw Blur zones on background screenshot (screenBlurs)
  // All blurs on the screenshot are drawn underneath the screenshot 1px border and underneath focus zones
  const isBlurOverAnyFocus = (blur: BlurZone) => {
    return focuses.some((f) => 
      blur.x < f.x + f.width && blur.x + blur.width > f.x &&
      blur.y < f.y + f.height && blur.y + blur.height > f.y
    );
  };

  const screenClip = { x: bgX, y: bgY, width: bgWidth, height: bgHeight, borderRadius: 0 };
  const screenBlurs = blurZones.filter((b) => b.layer === 'below' || !isBlurOverAnyFocus(b));
  const focusBlurs = blurZones.filter((b) => b.layer !== 'below' && isBlurOverAnyFocus(b));

  if (screenBlurs.length > 0) {
    screenBlurs.forEach((blur) => {
      drawSingleBlurZone(ctx, blur, interactive && !options.previewMode && blur.id === selectedBlurId, screenClip);
    });
  }

  // 4. Screenshot border: MUST ALWAYS HAVE A 1px BORDER IN #25465F (straight square corners)
  // Drawn strictly ON TOP of screenshot blurs (so blur never covers it), but BEHIND focus zones!
  ctx.save();
  ctx.strokeStyle = BASE_COLOR; // Strictly #25465F
  ctx.lineWidth = 1;
  ctx.strokeRect(bgX + 0.5, bgY + 0.5, bgWidth - 1, bgHeight - 1);
  ctx.restore();

  // 4.5. Draw Mask shapes positioned BEHIND focus zones (layer === 'below')
  if (maskShapes.length > 0) {
    maskShapes.forEach((mask) => {
      if (mask.layer === 'below') {
        drawSingleMaskShape(ctx, mask);
      }
    });
  }

  // 5. Draw Focus zones content & borders (renders on top of the screenshot, its 1px border, and background blurs/masks)
  // When Callout option is chosen, the focus zone disappears!
  if (!isCalloutMode) {
    focuses.forEach((focus) => {
      drawSingleFocusContentAndBorder(ctx, image, focus, { bgX, bgY, bgWidth, bgHeight, scale });
    });
  }

  // 5.5. Draw Blur zones positioned on focus zones (focusBlurs)
  if (focusBlurs.length > 0) {
    focusBlurs.forEach((blur) => {
      const blurCenterX = blur.x + blur.width / 2;
      const blurCenterY = blur.y + blur.height / 2;
      const containingFocus = focuses.find((f) => 
        blurCenterX >= f.x && blurCenterX <= f.x + f.width &&
        blurCenterY >= f.y && blurCenterY <= f.y + f.height
      );

      const focusClip = containingFocus ? {
        x: Math.round(containingFocus.x),
        y: Math.round(containingFocus.y),
        width: Math.round(containingFocus.width),
        height: Math.round(containingFocus.height),
        borderRadius: containingFocus.borderRadius ?? 10,
      } : screenClip;

      drawSingleBlurZone(ctx, blur, interactive && !options.previewMode && blur.id === selectedBlurId, focusClip);
    });
  }

  // 6. Draw Mask shapes positioned ABOVE focus zones (layer !== 'below', default)
  if (maskShapes.length > 0) {
    maskShapes.forEach((mask) => {
      if (mask.layer !== 'below') {
        drawSingleMaskShape(ctx, mask);
      }
    });
  }

  // 6.5. RÈGLE : Re-tracer les bordures de focus UNIQUEMENT si un flou interne a été dessiné par-dessus
  // Évite tout double-traçage qui détruit l'antialiasing et crée du crénelage
  if (!isCalloutMode && focuses.length > 0 && focusBlurs.length > 0) {
    focuses.forEach((focus) => {
      const destX = Math.round(focus.x);
      const destY = Math.round(focus.y);
      const destW = Math.round(focus.width);
      const destH = Math.round(focus.height);
      const radius = focus.borderRadius ?? 10;
      const bWidth = focus.borderWidth || 2;

      ctx.save();
      ctx.strokeStyle = focus.borderColor || BASE_COLOR;
      ctx.lineWidth = bWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.roundRect(destX, destY, destW, destH, radius);
      ctx.stroke();
      ctx.restore();
    });
  }

  // 7. Draw Triangles (15x13px en #25465F ou blanc, renders on top of blur zones)
  if (triangles.length > 0) {
    triangles.forEach((triangle) => {
      drawSingleTriangle(ctx, triangle);
    });
  }

  // 8. STEP BADGE: MUST BE A 20x20px SQUARE WITH 5px ROUNDED CORNERS,
  // NOT CUT BY THE RECTANGLE, STRICTLY NO BORDER, DRAWN AT THE VERY FOREGROUND (premier plan)
  // When Callout option is chosen, step badge disappears with focus zone!
  if (!isCalloutMode) {
    focuses.forEach((focus) => {
      if (focus.showStepBadge !== false && focus.stepNumber !== undefined) {
        drawStepBadge(ctx, focus, { bgX, bgY, bgWidth, bgHeight });
      }
    });
  }

  // 9. Callout Vignette (Detached magnified bubble at 5px gap with floor shadow)
  if (calloutVignette && calloutVignette.enabled) {
    drawCalloutVignette(ctx, image, calloutVignette, { bgX, bgY, bgWidth, bgHeight, scale }, {
      interactive: interactive && !options.previewMode,
      selectedPart: selectedCalloutPart,
      hoveredPart: hoveredCalloutPart,
    });
  }

  // If in Preview Mode, do NOT draw any guides, handles, rulers, or hover highlights
  if (options.previewMode) {
    return;
  }

  // 9. Rulers are rendered outside the checkerboard damier in CanvasWorkspace
  // (Not drawn on canvas to keep the transparency checkerboard clean)

  // 10. If interactive, draw smart alignment guides & user guides (ultra-discreet & small)
  if (interactive && showGuides) {
    if (globalStyles.snapToGuides !== false) {
      const phoneCenterX = bgX + bgWidth / 2;
      drawSymmetryAxis(ctx, phoneCenterX, bgY, bgHeight);
    }

    // Photoshop precision grid (if enabled)
    if (globalStyles.showGrid) {
      drawPhotoshopGrid(ctx, bgX, bgY, bgWidth, bgHeight, globalStyles.gridSize || 20);
    }

    if (smartGuides.length > 0) {
      drawSmartGuides(ctx, smartGuides, canvasWidth, canvasHeight);
    }

    if (userGuides.length > 0) {
      drawUserGuides(ctx, userGuides, canvasWidth, canvasHeight);
    }
  }

  // 11. If interactive, draw hover highlight & selection handles
  if (interactive && globalStyles.showHandles !== false) {
    // Total selected count across all types
    const totalSelectedCount = 
      (selectedFocusIds.length > 0 ? selectedFocusIds.length : (selectedFocusId ? 1 : 0)) +
      (selectedBlurIds.length > 0 ? selectedBlurIds.length : (selectedBlurId ? 1 : 0)) +
      (selectedMaskIds.length > 0 ? selectedMaskIds.length : (selectedMaskId ? 1 : 0)) +
      (selectedTriangleIds.length > 0 ? selectedTriangleIds.length : (selectedTriangleId ? 1 : 0));

    // Focus hover & selection (hidden when in Callout mode)
    if (!isCalloutMode) {
      focuses.forEach((focus) => {
        const isSelected = selectedFocusIds.length > 0 
          ? selectedFocusIds.includes(focus.id) 
          : (focus.id === selectedFocusId);
        const isHovered = focus.id === hoveredFocusId && !isSelected;

        if (isHovered) {
          drawFocusHoverHighlight(ctx, focus);
        } else if (isSelected) {
          drawFocusSelectionHandles(ctx, focus, focus.id === internalFramingFocusId);
        }
      });
    }

    // Blur hover & selection
    blurZones.forEach((blur) => {
      const isSelected = selectedBlurIds.length > 0 
        ? selectedBlurIds.includes(blur.id) 
        : (blur.id === selectedBlurId);
      const isHovered = blur.id === hoveredBlurId && !isSelected;

      if (isHovered) {
        drawBlurHoverHighlight(ctx, blur);
      } else if (isSelected) {
        drawGenericSelectionHandles(ctx, blur.x, blur.y, blur.width, blur.height, '#0284c7', blur.name || 'Zone de flou');
      }
    });

    // Mask hover & selection
    maskShapes.forEach((mask) => {
      const isSelected = selectedMaskIds.length > 0 
        ? selectedMaskIds.includes(mask.id) 
        : (mask.id === selectedMaskId);
      const isHovered = mask.id === hoveredMaskId && !isSelected;

      if (isHovered) {
        drawMaskHoverHighlight(ctx, mask);
      } else if (isSelected) {
        if (mask.multiplier?.enabled) {
          const cols = Math.max(1, mask.multiplier.cols || 4);
          const rows = Math.max(1, mask.multiplier.rows || 1);
          const gapX = mask.multiplier.gapX ?? 10;
          const gapY = mask.multiplier.gapY ?? 10;
          const totalW = cols * mask.width + (cols - 1) * gapX;
          const totalH = rows * mask.height + (rows - 1) * gapY;
          const centerX = mask.x + totalW / 2;
          const centerY = mask.y + totalH / 2;
          const rot = mask.rotation || 0;
          
          ctx.save();
          if (rot !== 0) {
            ctx.translate(centerX, centerY);
            ctx.rotate((rot * Math.PI) / 180);
            ctx.translate(-centerX, -centerY);
          }
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              const ix = mask.x + c * (mask.width + gapX);
              const iy = mask.y + r * (mask.height + gapY);
              ctx.strokeRect(ix, iy, mask.width, mask.height);
            }
          }
          ctx.restore();

          drawGenericSelectionHandles(
            ctx, 
            mask.x, 
            mask.y, 
            totalW, 
            totalH, 
            '#38bdf8', 
            `${mask.name || 'Forme'} (${cols * rows}x)`,
            mask.rotation || 0
          );
        } else {
          drawGenericSelectionHandles(
            ctx, 
            mask.x, 
            mask.y, 
            mask.width, 
            mask.height, 
            '#38bdf8', 
            mask.name || 'Forme',
            mask.rotation || 0
          );
        }
      }
    });

    // Triangle hover & selection (discreet micro handles, no bulky clutter)
    triangles.forEach((triangle) => {
      const isSelected = selectedTriangleIds.length > 0 
        ? selectedTriangleIds.includes(triangle.id) 
        : (triangle.id === selectedTriangleId);
      const isHovered = triangle.id === hoveredTriangleId && !isSelected;

      if (isHovered) {
        drawTriangleHoverHighlight(ctx, triangle);
      } else if (isSelected) {
        drawTriangleSelectionHandles(
          ctx, 
          triangle, 
          totalSelectedCount > 1
        );
      }
    });

    // Collective multi-selection bounding box when > 1 elements are selected
    if (totalSelectedCount > 1) {
      let bMinX = Infinity;
      let bMinY = Infinity;
      let bMaxX = -Infinity;
      let bMaxY = -Infinity;

      const activeFocusIds = selectedFocusIds.length > 0 ? selectedFocusIds : (selectedFocusId ? [selectedFocusId] : []);
      const activeBlurIds = selectedBlurIds.length > 0 ? selectedBlurIds : (selectedBlurId ? [selectedBlurId] : []);
      const activeMaskIds = selectedMaskIds.length > 0 ? selectedMaskIds : (selectedMaskId ? [selectedMaskId] : []);
      const activeTriangleIds = selectedTriangleIds.length > 0 ? selectedTriangleIds : (selectedTriangleId ? [selectedTriangleId] : []);

      focuses.filter(f => activeFocusIds.includes(f.id)).forEach(f => {
        bMinX = Math.min(bMinX, f.x);
        bMinY = Math.min(bMinY, f.y);
        bMaxX = Math.max(bMaxX, f.x + f.width);
        bMaxY = Math.max(bMaxY, f.y + f.height);
      });

      blurZones.filter(b => activeBlurIds.includes(b.id)).forEach(b => {
        bMinX = Math.min(bMinX, b.x);
        bMinY = Math.min(bMinY, b.y);
        bMaxX = Math.max(bMaxX, b.x + b.width);
        bMaxY = Math.max(bMaxY, b.y + b.height);
      });

      maskShapes.filter(m => activeMaskIds.includes(m.id)).forEach(m => {
        const mw = m.multiplier?.enabled ? (m.multiplier.cols || 4) * m.width + ((m.multiplier.cols || 4) - 1) * (m.multiplier.gapX ?? 10) : m.width;
        const mh = m.multiplier?.enabled ? (m.multiplier.rows || 1) * m.height + ((m.multiplier.rows || 1) - 1) * (m.multiplier.gapY ?? 10) : m.height;
        bMinX = Math.min(bMinX, m.x);
        bMinY = Math.min(bMinY, m.y);
        bMaxX = Math.max(bMaxX, m.x + mw);
        bMaxY = Math.max(bMaxY, m.y + mh);
      });

      triangles.filter(t => activeTriangleIds.includes(t.id)).forEach(t => {
        bMinX = Math.min(bMinX, t.x);
        bMinY = Math.min(bMinY, t.y);
        bMaxX = Math.max(bMaxX, t.x + (t.width || 15));
        bMaxY = Math.max(bMaxY, t.y + (t.height || 13));
      });

      if (bMinX !== Infinity && bMaxX !== -Infinity) {
        ctx.save();
        ctx.strokeStyle = '#0088cc';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(bMinX - 4, bMinY - 4, bMaxX - bMinX + 8, bMaxY - bMinY + 8);
        ctx.setLineDash([]);

        // Small indicator badge
        const badgeText = `${totalSelectedCount} éléments`;
        ctx.font = 'bold 8.5px system-ui, sans-serif';
        const tw = ctx.measureText(badgeText).width;
        const bx = bMinX - 4;
        const by = Math.max(4, bMinY - 4 - 15);
        ctx.fillStyle = '#0088cc';
        ctx.beginPath();
        ctx.roundRect(bx, by, tw + 10, 13, 3);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.fillText(badgeText, bx + 5, by + 9.5);
        ctx.restore();
      }
    }

    // Photoshop Corner Rotation Arc Indicator
    if (hoveredRotationCorner) {
      let rect: { x: number; y: number; width: number; height: number; rotation?: number } | null = null;
      if (hoveredRotationCorner.type === 'mask') {
        const m = maskShapes.find(s => s.id === hoveredRotationCorner.id);
        if (m) {
          const cols = m.multiplier?.enabled ? Math.max(1, m.multiplier.cols || 4) : 1;
          const rows = m.multiplier?.enabled ? Math.max(1, m.multiplier.rows || 1) : 1;
          const gapX = m.multiplier?.gapX ?? 10;
          const gapY = m.multiplier?.gapY ?? 10;
          const totalW = m.multiplier?.enabled ? cols * m.width + (cols - 1) * gapX : m.width;
          const totalH = m.multiplier?.enabled ? rows * m.height + (rows - 1) * gapY : m.height;
          rect = { x: m.x, y: m.y, width: totalW, height: totalH, rotation: m.rotation };
        }
      } else if (hoveredRotationCorner.type === 'triangle') {
        const t = triangles.find(s => s.id === hoveredRotationCorner.id);
        if (t) rect = { x: t.x, y: t.y, width: t.width || 15, height: t.height || 13, rotation: t.rotation };
      }

      if (rect) {
        const corner = hoveredRotationCorner.corner as 'nw' | 'ne' | 'se' | 'sw';
        const rot = rect.rotation || 0;
        const centerX = rect.x + rect.width / 2;
        const centerY = rect.y + rect.height / 2;
        let localCx = rect.x;
        let localCy = rect.y;
        if (corner === 'ne') localCx = rect.x + rect.width;
        if (corner === 'se') { localCx = rect.x + rect.width; localCy = rect.y + rect.height; }
        if (corner === 'sw') { localCy = rect.y + rect.height; }

        // Rotate corner to canvas coordinates
        const rad = (rot * Math.PI) / 180;
        const dx = localCx - centerX;
        const dy = localCy - centerY;
        const worldCornerX = centerX + dx * Math.cos(rad) - dy * Math.sin(rad);
        const worldCornerY = centerY + dx * Math.sin(rad) + dy * Math.cos(rad);

        drawPhotoshopRotationIndicator(ctx, worldCornerX, worldCornerY, corner, rot);
      }
    }

    // Marquee Selection Rectangle (Lasso / Drag selection)
    if (marqueeRect && (marqueeRect.width > 2 || marqueeRect.height > 2)) {
      ctx.save();
      ctx.fillStyle = 'rgba(0, 136, 204, 0.12)';
      ctx.strokeStyle = '#0088cc';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.fillRect(marqueeRect.x, marqueeRect.y, marqueeRect.width, marqueeRect.height);
      ctx.strokeRect(marqueeRect.x, marqueeRect.y, marqueeRect.width, marqueeRect.height);
      ctx.restore();
    }
  }
}

/**
 * Renders a single Focus card:
 * - Drop shadow
 * - Rounded corners (10px default)
 * - Magnified un-tinted screenshot area
 * - Border in #25465F (2 pt)
 */
function drawSingleFocusContentAndBorder(
  ctx: CanvasRenderingContext2D,
  image: LoadedImage,
  focus: FocusZone,
  bounds: { bgX: number; bgY: number; bgWidth: number; bgHeight: number; scale: number }
) {
  const { bgX, bgY, bgWidth, bgHeight, scale } = bounds;
  const zoom = Math.max(1.0, focus.zoom || 1.0);
  const radius = Math.max(0, focus.borderRadius ?? 10);

  const destX = Math.round(focus.x);
  const destY = Math.round(focus.y);
  const destW = Math.round(focus.width);
  const destH = Math.round(focus.height);

  const compCenterX = focus.x + focus.width / 2;
  const compCenterY = focus.y + focus.height / 2;

  // Use custom alternate screenshot for this focus zone if attached, preserving exact zoom characteristics
  const customEl = focus.customImage
    ? resolveCachedImageElement(focus.customImage.dataUrl, focus.customImage.element)
    : null;
  const sourceEl = customEl || image.element;
  const origImgW = customEl
    ? (focus.customImage?.originalWidth || customEl.naturalWidth || customEl.width)
    : (image.originalWidth || image.element.naturalWidth || image.element.width);
  const origImgH = customEl
    ? (focus.customImage?.originalHeight || customEl.naturalHeight || customEl.height)
    : (image.originalHeight || image.element.naturalHeight || image.element.height);

  const refBgWidth = bgWidth > 0 ? bgWidth : 180;
  const sourceScale = customEl && origImgW > 0 ? (refBgWidth / origImgW) : scale;
  const customDisplayH = origImgH * sourceScale;
  const sourceBgX = bgX;
  const sourceBgY = customEl && customDisplayH < bgHeight * 0.75
    ? bgY + (bgHeight - customDisplayH) / 2
    : bgY;

  // sourceOffsetX & sourceOffsetY: décalage du screenshot dans la zone focus sans altérer la capture d'origine
  const origCenterX = (compCenterX - sourceBgX) / sourceScale - (focus.sourceOffsetX || 0) / (sourceScale * zoom);
  const origCenterY = (compCenterY - sourceBgY) / sourceScale - (focus.sourceOffsetY || 0) / (sourceScale * zoom);

  const origCropW = (destW / zoom) / sourceScale;
  const origCropH = (destH / zoom) / sourceScale;

  const origSrcX = origCenterX - origCropW / 2;
  const origSrcY = origCenterY - origCropH / 2;

  const bgColor = focus.backgroundColor || '#ffffff';
  const isTransparentBg = bgColor === 'transparent';

  // A. Drop Shadow under the focus card (Photoshop: opacité 30%, angle 90°, distance 2px, taille 2px, #25465F)
  if (focus.hasShadow !== false) {
    const shadowColorHex = focus.shadowColor || BASE_COLOR;
    const shadowOpacity = focus.shadowOpacity ?? 0.30;
    const angle = focus.shadowAngle ?? 90;
    const distance = focus.shadowDistance ?? (focus.shadowOffsetY ?? 2);
    const size = focus.shadowSize ?? (focus.shadowBlur ?? 2);
    const rad = (angle * Math.PI) / 180;
    const offX = focus.shadowOffsetX ?? Math.round(distance * Math.cos(rad - Math.PI / 2) * 0);
    const offY = focus.shadowOffsetY ?? (angle === 90 ? distance : Math.round(distance * Math.sin(rad)));

    if (isTransparentBg) {
      // Isolated offscreen shadow so transparent focus background never shows a white fill
      const pad = Math.ceil(size * 2 + Math.max(Math.abs(offX), Math.abs(offY)) + 12);
      const sCanvas = document.createElement('canvas');
      sCanvas.width = Math.max(1, destW + pad * 2);
      sCanvas.height = Math.max(1, destH + pad * 2);
      const sCtx = sCanvas.getContext('2d');
      if (sCtx) {
        sCtx.shadowColor = hexToRgba(shadowColorHex, shadowOpacity);
        sCtx.shadowOffsetX = offX;
        sCtx.shadowOffsetY = offY;
        sCtx.shadowBlur = size;
        sCtx.fillStyle = '#000000';
        sCtx.beginPath();
        sCtx.roundRect(pad, pad, destW, destH, radius);
        sCtx.fill();

        sCtx.save();
        sCtx.globalCompositeOperation = 'destination-out';
        sCtx.beginPath();
        sCtx.roundRect(pad, pad, destW, destH, radius);
        sCtx.fill();
        sCtx.restore();

        ctx.drawImage(sCanvas, destX - pad, destY - pad);
      }
    } else {
      ctx.save();
      ctx.shadowColor = hexToRgba(shadowColorHex, shadowOpacity);
      ctx.shadowOffsetX = offX;
      ctx.shadowOffsetY = offY;
      ctx.shadowBlur = size;

      ctx.fillStyle = bgColor;
      ctx.beginPath();
      ctx.roundRect(destX, destY, destW, destH, radius);
      ctx.fill();
      ctx.restore();
    }
  }

  // B. Draw clipped and magnified content with rounded corners
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(destX, destY, destW, destH, radius);
  ctx.clip();

  if (!isTransparentBg) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(destX, destY, destW, destH);
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  drawImageSafeClipped(
    ctx,
    sourceEl,
    origSrcX,
    origSrcY,
    origCropW,
    origCropH,
    destX,
    destY,
    destW,
    destH,
    origImgW,
    origImgH
  );

  ctx.restore();

  // C. Border stroke (2 pt in #25465F, rounded corners 10px)
  ctx.save();
  const bWidth = focus.borderWidth || 2;
  ctx.strokeStyle = focus.borderColor || BASE_COLOR;
  ctx.lineWidth = bWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.roundRect(destX, destY, destW, destH, radius);
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws the numbered step badge:
 * - MUST be a 20x20px square with 5px rounded corners.
 * - Odd numbers on left vertical edge of screenshot (bgX)
 * - Even numbers on right vertical edge of screenshot (bgX + bgWidth)
 * - MUST NOT be cut off by the rectangle: drawn on the top layer, strictly unclipped.
 * - Exactly matching reference image: positioned at the top edge of the focus zone,
 *   sitting 14px above focus.y (the white card top line passes below the number),
 *   and overlapping the first 6px of the card.
 * - STRICTLY NO BORDER / CONTOUR.
 */
function drawStepBadge(
  ctx: CanvasRenderingContext2D, 
  focus: FocusZone,
  bounds: { bgX: number; bgY: number; bgWidth: number; bgHeight: number }
) {
  const { bgX, bgWidth } = bounds;
  const badgeW = 20;
  const badgeH = 20;
  const badgeRadius = 5;
  const num = focus.stepNumber || 1;

  const isVertical = focus.orientation === 'vertical' || focus.height > focus.width;

  let alignLeft = true;
  if (focus.badgePosition === 'left') {
    alignLeft = true;
  } else if (focus.badgePosition === 'right') {
    alignLeft = false;
  } else {
    // 'auto': Odd on left edge, Even on right edge (or based on vertical focus placement)
    if (isVertical) {
      const focusCenterX = focus.x + focus.width / 2;
      const phoneCenterX = bgX + bgWidth / 2;
      alignLeft = focusCenterX < phoneCenterX;
    } else {
      alignLeft = num % 2 !== 0;
    }
  }

  // Centered horizontally on the vertical border of the imported original screenshot (50% inside, 50% outside)
  const badgeX = alignLeft
    ? Math.round(bgX - badgeW / 2)
    : Math.round(bgX + bgWidth - badgeW / 2);

  // Position: la pastille dépasse de 15 px au-dessus de la zone focus
  // (15 px au-dessus de focus.y, et les 5 px du bas reposent sur le haut de la zone focus)
  const badgeY = Math.round(focus.y - 15);

  ctx.save();
  // Fill badge (strictly no contour / stroke)
  ctx.fillStyle = focus.badgeColor || focus.borderColor || BASE_COLOR;
  ctx.beginPath();
  ctx.roundRect(badgeX, badgeY, badgeW, badgeH, badgeRadius);
  ctx.fill();

  // Text: White, Bold, perfectly and equally centered in the badge box
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 11px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';

  const text = String(num);
  const metrics = ctx.measureText(text);
  const ascent = metrics.actualBoundingBoxAscent;
  const descent = metrics.actualBoundingBoxDescent;
  // Mathematical optical vertical and horizontal center
  const centerY = badgeY + (badgeH + ascent - descent) / 2;
  const centerX = badgeX + badgeW / 2;

  ctx.fillText(text, centerX, centerY);
  ctx.restore();
}

/**
 * Draws an advanced anonymization blur zone directly on the canvas.
 * Guaranteed to be rendered strictly UNDERNEATH all other objects (focus, masks, triangles, vignettes).
 * Supports:
 * - 'gaussian': Pure optical Gaussian blur
 * - 'frosted': Milky frosted glass with top subtle highlight
 * - 'pixelate': High-definition mosaic pixelation
 * - 'smoked': Smoked dark glass blur
 * - Customizable intensity (blurRadius / pixel size)
 * - Customizable opacity (0.05 to 1.0)
 * - Corner rounding (borderRadius)
 */
function drawSingleBlurZone(
  ctx: CanvasRenderingContext2D,
  blur: BlurZone,
  showIndicator = false,
  clipBounds?: { x: number; y: number; width: number; height: number; borderRadius?: number }
) {
  const { x, y, width: w, height: h } = blur;
  if (w <= 0 || h <= 0) return;

  const radius = blur.borderRadius ?? 4;
  const userRadius = Math.max(2, Math.min(60, blur.blurRadius || 18));
  const opacity = Math.max(0.05, Math.min(1.0, blur.opacity ?? 1.0));
  const blurType = blur.blurType || 'gaussian';

  // Extract current 2D canvas transform matrix (handles export scale, preview modal scale, and offsets)
  const matrix = ctx.getTransform();
  const scaleX = Math.hypot(matrix.a, matrix.b) || 1;
  const scaleY = Math.hypot(matrix.c, matrix.d) || 1;

  // Physical canvas pixel coordinates for the blur zone
  const destX = Math.round(x * matrix.a + y * matrix.c + matrix.e);
  const destY = Math.round(x * matrix.b + y * matrix.d + matrix.f);
  const destW = Math.max(1, Math.round(w * scaleX));
  const destH = Math.max(1, Math.round(h * scaleY));

  // Determine valid overlap with physical ctx.canvas
  const clampedX = Math.max(0, Math.min(ctx.canvas.width, destX));
  const clampedY = Math.max(0, Math.min(ctx.canvas.height, destY));
  const clampedW = Math.max(0, Math.min(ctx.canvas.width - clampedX, destX + destW - clampedX));
  const clampedH = Math.max(0, Math.min(ctx.canvas.height - clampedY, destY + destH - clampedY));

  if (clampedW <= 0 || clampedH <= 0) return;

  try {
    if (blurType === 'pixelate') {
      // 1. PIXELATE / MOSAIC REDACTION
      const blockSize = blur.pixelSize || Math.max(4, Math.min(32, Math.round(userRadius * 0.85)));
      const tinyW = Math.max(1, Math.round(destW / (blockSize * scaleX)));
      const tinyH = Math.max(1, Math.round(destH / (blockSize * scaleY)));

      // Snapshot directly from canvas
      const offscreen = document.createElement('canvas');
      offscreen.width = clampedW;
      offscreen.height = clampedH;
      const offCtx = offscreen.getContext('2d');
      if (!offCtx) return;
      offCtx.drawImage(ctx.canvas, clampedX, clampedY, clampedW, clampedH, 0, 0, clampedW, clampedH);

      const pixelCanvas = document.createElement('canvas');
      pixelCanvas.width = tinyW;
      pixelCanvas.height = tinyH;
      const pixelCtx = pixelCanvas.getContext('2d');
      if (pixelCtx) {
        pixelCtx.imageSmoothingEnabled = false;
        pixelCtx.drawImage(offscreen, 0, 0, clampedW, clampedH, 0, 0, tinyW, tinyH);

        ctx.save();
        if (clipBounds) {
          ctx.beginPath();
          if (clipBounds.borderRadius) {
            ctx.roundRect(clipBounds.x, clipBounds.y, clipBounds.width, clipBounds.height, clipBounds.borderRadius);
          } else {
            ctx.rect(clipBounds.x, clipBounds.y, clipBounds.width, clipBounds.height);
          }
          ctx.clip();
        }
        ctx.globalAlpha = opacity;
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, radius);
        ctx.clip();

        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(pixelCanvas, 0, 0, tinyW, tinyH, x, y, w, h);
        ctx.restore();
      }
    } else {
      // 2. OPTICAL BLURS: GAUSSIAN, FROSTED, SMOKED
      // Generous clamp-to-edge padding: ensures the Gaussian kernel NEVER fades to transparent or black at borders
      const pad = Math.ceil(userRadius * 2.2 * scaleX) + 24;
      const totalW = destW + pad * 2;
      const totalH = destH + pad * 2;

      const sourceCanvas = document.createElement('canvas');
      sourceCanvas.width = totalW;
      sourceCanvas.height = totalH;
      const sourceCtx = sourceCanvas.getContext('2d');
      if (!sourceCtx) return;

      // Compute average color of sampled region for solid 100% opaque backdrop
      const avgCanvas = document.createElement('canvas');
      avgCanvas.width = 1;
      avgCanvas.height = 1;
      const avgCtx = avgCanvas.getContext('2d');
      let avgFill = '#e2e8f0';
      if (avgCtx) {
        avgCtx.drawImage(ctx.canvas, clampedX, clampedY, clampedW, clampedH, 0, 0, 1, 1);
        const p = avgCtx.getImageData(0, 0, 1, 1).data;
        if (p[3] > 10) {
          avgFill = `rgb(${p[0]}, ${p[1]}, ${p[2]})`;
        }
      }

      // Pre-fill entire padded canvas with solid average color (prevents transparent black bleed-through)
      sourceCtx.fillStyle = avgFill;
      sourceCtx.fillRect(0, 0, totalW, totalH);

      // Draw sampled canvas pixels into the central zone (pad, pad, destW, destH)
      const targetInSourceX = pad + (clampedX - destX);
      const targetInSourceY = pad + (clampedY - destY);
      sourceCtx.drawImage(
        ctx.canvas,
        clampedX,
        clampedY,
        clampedW,
        clampedH,
        targetInSourceX,
        targetInSourceY,
        clampedW,
        clampedH
      );

      // CLAMP-TO-EDGE BORDER REPLICATION:
      // Replicate the perimeter pixels of the central zone across the outer pad margins
      // Left margin
      sourceCtx.drawImage(sourceCanvas, pad, pad, 1, destH, 0, pad, pad, destH);
      // Right margin
      sourceCtx.drawImage(sourceCanvas, pad + destW - 1, pad, 1, destH, pad + destW, pad, pad, destH);
      // Top margin (spans full totalW including top corners)
      sourceCtx.drawImage(sourceCanvas, 0, pad, totalW, 1, 0, 0, totalW, pad);
      // Bottom margin (spans full totalW including bottom corners)
      sourceCtx.drawImage(sourceCanvas, 0, pad + destH - 1, totalW, 1, 0, pad + destH, totalW, pad);

      // Dual-stage downsample: dissolves high-frequency contours (sharp letters, icons)
      const scaleDivisor = Math.max(2, Math.min(5, Math.round(userRadius / 4)));
      const downW = Math.max(4, Math.floor(totalW / scaleDivisor));
      const downH = Math.max(4, Math.floor(totalH / scaleDivisor));

      const downCanvas = document.createElement('canvas');
      downCanvas.width = downW;
      downCanvas.height = downH;
      const downCtx = downCanvas.getContext('2d');
      if (downCtx) {
        downCtx.imageSmoothingEnabled = true;
        downCtx.imageSmoothingQuality = 'high';
        downCtx.drawImage(sourceCanvas, 0, 0, totalW, totalH, 0, 0, downW, downH);

        // Pre-rasterize Gaussian blur on an offscreen canvas
        const blurredCanvas = document.createElement('canvas');
        blurredCanvas.width = totalW;
        blurredCanvas.height = totalH;
        const blurCtx = blurredCanvas.getContext('2d');
        if (blurCtx) {
          blurCtx.imageSmoothingEnabled = true;
          blurCtx.imageSmoothingQuality = 'high';
          const blurPx = Math.max(4, Math.round(userRadius * 0.75 * scaleX));
          blurCtx.filter = `blur(${blurPx}px)`;
          blurCtx.drawImage(downCanvas, 0, 0, downW, downH, 0, 0, totalW, totalH);
          blurCtx.filter = 'none';

          // Draw central blurred region (pad, pad, destW, destH) strictly into (x, y, w, h)
          ctx.save();
          if (clipBounds) {
            ctx.beginPath();
            if (clipBounds.borderRadius) {
              ctx.roundRect(clipBounds.x, clipBounds.y, clipBounds.width, clipBounds.height, clipBounds.borderRadius);
            } else {
              ctx.rect(clipBounds.x, clipBounds.y, clipBounds.width, clipBounds.height);
            }
            ctx.clip();
          }
          ctx.globalAlpha = opacity;
          ctx.beginPath();
          ctx.roundRect(x, y, w, h, radius);
          ctx.clip();

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(
            blurredCanvas,
            pad,
            pad,
            destW,
            destH,
            x,
            y,
            w,
            h
          );

          if (blurType === 'frosted') {
            // Dépoli : Voile translucide blanc laiteux + reflet givré en haut
            ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
            ctx.fillRect(x, y, w, h);

            const grad = ctx.createLinearGradient(x, y, x, y + Math.min(h, 26));
            grad.addColorStop(0, 'rgba(255, 255, 255, 0.35)');
            grad.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
            ctx.fillStyle = grad;
            ctx.fillRect(x, y, w, Math.min(h, 26));
          } else if (blurType === 'smoked') {
            // Fumé : Voile sombre élégant pour assombrir et masquer avec discrétion
            ctx.fillStyle = 'rgba(15, 23, 42, 0.40)';
            ctx.fillRect(x, y, w, h);
          }

          ctx.restore();
        }
      }
    }
  } catch (e) {
    console.error('Error applying blur:', e);
  }

  // Subtle border only for interactive positioning when selected
  if (showIndicator) {
    ctx.save();
    if (clipBounds) {
      ctx.beginPath();
      if (clipBounds.borderRadius) {
        ctx.roundRect(clipBounds.x, clipBounds.y, clipBounds.width, clipBounds.height, clipBounds.borderRadius);
      } else {
        ctx.rect(clipBounds.x, clipBounds.y, clipBounds.width, clipBounds.height);
      }
      ctx.clip();
    }
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
    ctx.lineWidth = 1;
    ctx.setLineDash([2.5, 2.5]);
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Draws a mask shape to hide portions:
 * Supports custom color (#25465F by default), border contour, and clipping mask with secondary screenshot!
 */
function drawSingleMaskShape(
  ctx: CanvasRenderingContext2D,
  mask: MaskShape
) {
  const radius = Math.min(mask.borderRadius ?? 13, mask.width / 2, mask.height / 2);
  const color = mask.color || BASE_COLOR;
  const opacity = mask.opacity ?? 1.0;

  const cols = mask.multiplier?.enabled ? Math.max(1, mask.multiplier.cols || 4) : 1;
  const rows = mask.multiplier?.enabled ? Math.max(1, mask.multiplier.rows || 1) : 1;
  const gapX = mask.multiplier?.gapX ?? 10;
  const gapY = mask.multiplier?.gapY ?? 10;
  const totalW = cols * mask.width + (cols - 1) * gapX;
  const totalH = rows * mask.height + (rows - 1) * gapY;
  const centerX = mask.x + totalW / 2;
  const centerY = mask.y + totalH / 2;
  const rotation = mask.rotation || 0;

  ctx.save();
  if (rotation !== 0) {
    ctx.translate(centerX, centerY);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.translate(-centerX, -centerY);
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const curX = mask.x + c * (mask.width + gapX);
      const curY = mask.y + r * (mask.height + gapY);

      ctx.save();
      ctx.globalAlpha = opacity;

      // 1. Clipping mask with an imported screenshot if present
      if (mask.clipImage && (mask.clipImage.element || mask.clipImage.dataUrl)) {
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(curX, curY, mask.width, mask.height, radius);
        ctx.clip();

        // Background base
        ctx.fillStyle = color;
        ctx.fillRect(curX, curY, mask.width, mask.height);

        const imgEl = resolveCachedImageElement(mask.clipImage.dataUrl, mask.clipImage.element);
        if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
          const scale = mask.clipImage.scale ?? 1;
          const offX = mask.clipImage.offsetX ?? 0;
          const offY = mask.clipImage.offsetY ?? 0;

          const destW = mask.width * scale;
          const destH = mask.height * scale;
          const destX = curX + (mask.width - destW) / 2 + offX;
          const destY = curY + (mask.height - destH) / 2 + offY;

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(imgEl, destX, destY, destW, destH);
        }
        ctx.restore();
      } else {
        // Standard solid color fill
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.roundRect(curX, curY, mask.width, mask.height, radius);
        ctx.fill();
      }

      // 2. Contour / Border (only if explicit borderWidth > 0)
      if (mask.borderWidth && mask.borderWidth > 0) {
        ctx.save();
        ctx.strokeStyle = mask.borderColor || BASE_COLOR;
        ctx.lineWidth = mask.borderWidth;
        if (mask.borderStyle === 'dashed') {
          ctx.setLineDash([4, 3]);
        } else if (mask.borderStyle === 'dotted') {
          ctx.setLineDash([2, 2]);
        } else {
          ctx.setLineDash([]);
        }
        ctx.beginPath();
        ctx.roundRect(curX, curY, mask.width, mask.height, radius);
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    }
  }

  ctx.restore();
}

/**
 * Draws a 15x13px Triangle:
 * - Default size: 15px width × 13px height
 * - Color: #25465F or white (#ffffff)
 * - Orientation: down (default), up, left, right
 */
function drawSingleTriangle(
  ctx: CanvasRenderingContext2D,
  triangle: TriangleShape
) {
  const { x, y, width: w, height: h, color, direction = 'up', opacity = 1, rotation = 0 } = triangle;
  const centerX = x + w / 2;
  const centerY = y + h / 2;

  ctx.save();
  ctx.globalAlpha = opacity;

  if (rotation !== 0) {
    ctx.translate(centerX, centerY);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.translate(-centerX, -centerY);
  }

  ctx.beginPath();
  if (direction === 'down') {
    // Pointing downward: flat top, point at bottom center
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w / 2, y + h);
  } else if (direction === 'up') {
    // Pointing upward: point at top center, flat bottom
    ctx.moveTo(x + w / 2, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
  } else if (direction === 'left') {
    // Pointing left
    ctx.moveTo(x, y + h / 2);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h);
  } else {
    // Pointing right
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y + h / 2);
    ctx.lineTo(x, y + h);
  }
  ctx.closePath();

  ctx.fillStyle = color || BASE_COLOR;
  ctx.fill();

  if (triangle.borderWidth && triangle.borderWidth > 0) {
    ctx.strokeStyle = triangle.borderColor || BASE_COLOR;
    ctx.lineWidth = triangle.borderWidth;
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * High-visibility ergonomic hover highlight for Focus zone
 */
function drawFocusHoverHighlight(ctx: CanvasRenderingContext2D, focus: FocusZone) {
  const { x, y, width: w, height: h, borderRadius = 10 } = focus;

  ctx.save();
  // Soft glowing outer halo without obscuring tags
  ctx.shadowColor = 'rgba(56, 189, 248, 0.4)';
  ctx.shadowBlur = 6;
  ctx.strokeStyle = '#0284c7';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x - 1, y - 1, w + 2, h + 2, borderRadius + 1);
  ctx.stroke();
  ctx.restore();
}

/**
 * High-visibility ergonomic hover highlight for Blur zone
 */
function drawBlurHoverHighlight(ctx: CanvasRenderingContext2D, blur: BlurZone) {
  const { x, y, width: w, height: h, borderRadius = 4 } = blur;

  ctx.save();
  ctx.shadowColor = 'rgba(56, 189, 248, 0.5)';
  ctx.shadowBlur = 6;
  ctx.strokeStyle = '#0284c7';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x - 1, y - 1, w + 2, h + 2, borderRadius + 1);
  ctx.stroke();
  ctx.restore();
}

/**
 * High-visibility ergonomic hover highlight for Mask shape
 */
function drawMaskHoverHighlight(ctx: CanvasRenderingContext2D, mask: MaskShape) {
  const { x, y, width: w, height: h, rotation = 0 } = mask;
  const borderRadius = Math.min(mask.borderRadius ?? 13, w / 2, h / 2);
  const cols = mask.multiplier?.enabled ? Math.max(1, mask.multiplier.cols || 4) : 1;
  const rows = mask.multiplier?.enabled ? Math.max(1, mask.multiplier.rows || 1) : 1;
  const gapX = mask.multiplier?.gapX ?? 10;
  const gapY = mask.multiplier?.gapY ?? 10;
  const totalW = cols * w + (cols - 1) * gapX;
  const totalH = rows * h + (rows - 1) * gapY;
  const centerX = x + totalW / 2;
  const centerY = y + totalH / 2;

  ctx.save();
  if (rotation !== 0) {
    ctx.translate(centerX, centerY);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.translate(-centerX, -centerY);
  }

  ctx.shadowColor = 'rgba(56, 189, 248, 0.5)';
  ctx.shadowBlur = 6;
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.5;

  if (mask.multiplier?.enabled) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const curX = x + c * (w + gapX);
        const curY = y + r * (h + gapY);
        ctx.beginPath();
        ctx.roundRect(curX - 1, curY - 1, w + 2, h + 2, borderRadius + 1);
        ctx.stroke();
      }
    }
  } else {
    ctx.beginPath();
    ctx.roundRect(x - 1, y - 1, w + 2, h + 2, borderRadius + 1);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * High-visibility hover highlight for Triangle
 */
function drawTriangleHoverHighlight(ctx: CanvasRenderingContext2D, triangle: TriangleShape) {
  const { x, y, width: w, height: h, rotation = 0 } = triangle;
  const centerX = x + w / 2;
  const centerY = y + h / 2;

  ctx.save();
  if (rotation !== 0) {
    ctx.translate(centerX, centerY);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.translate(-centerX, -centerY);
  }

  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x - 2, y - 2, w + 4, h + 4);
  ctx.restore();
}

/**
 * Draws a discreet Photoshop-style rotation arc indicator near the corner being rotated/hovered
 */
export function drawPhotoshopRotationIndicator(
  ctx: CanvasRenderingContext2D,
  cornerX: number,
  cornerY: number,
  corner: 'nw' | 'ne' | 'se' | 'sw',
  rotation = 0
) {
  ctx.save();
  ctx.translate(cornerX, cornerY);
  if (rotation !== 0) {
    ctx.rotate((rotation * Math.PI) / 180);
  }

  // Offset arc slightly outside the corner (8px offset)
  const offset = 9;
  let arcCenterX = 0;
  let arcCenterY = 0;
  let startAngle = 0;
  let endAngle = 0;

  if (corner === 'nw') {
    arcCenterX = -offset;
    arcCenterY = -offset;
    startAngle = Math.PI * 0.9;
    endAngle = Math.PI * 1.6;
  } else if (corner === 'ne') {
    arcCenterX = offset;
    arcCenterY = -offset;
    startAngle = Math.PI * 1.4;
    endAngle = Math.PI * 2.1;
  } else if (corner === 'se') {
    arcCenterX = offset;
    arcCenterY = offset;
    startAngle = Math.PI * -0.1;
    endAngle = Math.PI * 0.6;
  } else {
    arcCenterX = -offset;
    arcCenterY = offset;
    startAngle = Math.PI * 0.4;
    endAngle = Math.PI * 1.1;
  }

  // Draw curved arc
  ctx.strokeStyle = '#0088cc';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(arcCenterX, arcCenterY, 8, startAngle, endAngle);
  ctx.stroke();

  // Subtle directional arrowhead
  ctx.fillStyle = '#0088cc';
  ctx.beginPath();
  const tipX = arcCenterX + 8 * Math.cos(endAngle);
  const tipY = arcCenterY + 8 * Math.sin(endAngle);
  ctx.arc(tipX, tipY, 2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Sleek, ultra-discreet selection handles for Triangles (15x13px).
 * - Ultra-fine 0.75px dotted boundary
 * - Micro corner points (radius: 1.2px)
 * - Absolutely NO protruding stem or oversized clutter
 */
function drawTriangleSelectionHandles(
  ctx: CanvasRenderingContext2D,
  triangle: TriangleShape,
  isMultiSelected = false
) {
  const { x, y, width: w, height: h, rotation = 0 } = triangle;
  const centerX = x + w / 2;
  const centerY = y + h / 2;

  ctx.save();
  if (rotation !== 0) {
    ctx.translate(centerX, centerY);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.translate(-centerX, -centerY);
  }

  // 1. Ultra-fine discreet bounding outline
  ctx.strokeStyle = isMultiSelected ? '#0088cc' : '#f59e0b';
  ctx.lineWidth = 0.75;
  ctx.setLineDash([2, 2]);
  ctx.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1);
  ctx.setLineDash([]);

  // 2. Micro handles: only 4 discreet points at corners, radius 1.2px
  const radius = 1.2;
  const corners = [
    { cx: x - 0.5, cy: y - 0.5 },
    { cx: x + w + 0.5, cy: y - 0.5 },
    { cx: x - 0.5, cy: y + h + 0.5 },
    { cx: x + w + 0.5, cy: y + h + 0.5 },
  ];

  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = isMultiSelected ? '#0088cc' : '#f59e0b';
  ctx.lineWidth = 0.6;
  corners.forEach(({ cx, cy }) => {
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });

  // 3. Subtle rotation angle indicator if rotated
  if (Math.abs(rotation) > 0.5) {
    ctx.save();
    ctx.font = 'bold 7.5px system-ui, sans-serif';
    const angleStr = `${Math.round(rotation)}°`;
    const tw = ctx.measureText(angleStr).width;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.beginPath();
    ctx.roundRect(centerX - tw / 2 - 3, y - 13, tw + 6, 10, 2.5);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(angleStr, centerX, y - 5.5);
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Generic selection handles for blur or mask shapes (discreet, 8 micro-handles, no bulky stem)
 */
function drawGenericSelectionHandles(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color = '#38bdf8',
  _label?: string,
  rotation = 0
) {
  const centerX = x + w / 2;
  const centerY = y + h / 2;

  ctx.save();
  if (rotation !== 0) {
    ctx.translate(centerX, centerY);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.translate(-centerX, -centerY);
  }

  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.8;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  ctx.strokeRect(x, y, w, h);
  ctx.setLineDash([]);

  // 8 sleek micro-handles (corners + midpoints) - reduced from 2.25 to 1.7px for refinement
  const radius = 1.7;
  const corners = [
    { cx: x, cy: y },
    { cx: x + w / 2, cy: y },
    { cx: x + w, cy: y },
    { cx: x, cy: y + h / 2 },
    { cx: x + w, cy: y + h / 2 },
    { cx: x, cy: y + h },
    { cx: x + w / 2, cy: y + h },
    { cx: x + w, cy: y + h },
  ];

  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.8;
  ctx.globalAlpha = 0.95;
  corners.forEach(({ cx, cy }) => {
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });

  // Subtle rotation angle tooltip if rotated
  if (Math.abs(rotation) > 0.5) {
    ctx.save();
    ctx.font = 'bold 8px system-ui, sans-serif';
    const angleStr = `${Math.round(rotation)}°`;
    const tw = ctx.measureText(angleStr).width;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.beginPath();
    ctx.roundRect(centerX - tw / 2 - 3, y - 14, tw + 6, 11, 3);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(angleStr, centerX, y - 5.5);
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Draws pixel metric rulers along the top and left
 */
function drawRulers(ctx: CanvasRenderingContext2D, bgX: number, bgY: number, bgW: number, bgH: number) {
  ctx.save();
  ctx.fillStyle = 'rgba(148, 163, 184, 0.6)';
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.font = '7.5px "JetBrains Mono", Menlo, monospace';
  ctx.lineWidth = 0.5;

  const rulerY = Math.max(8, bgY - 6);
  ctx.beginPath();
  ctx.moveTo(bgX, rulerY);
  ctx.lineTo(bgX + bgW, rulerY);
  ctx.stroke();

  for (let x = 0; x <= bgW; x += 50) {
    const rx = bgX + x;
    const isMajor = x % 100 === 0;
    ctx.beginPath();
    ctx.moveTo(rx, rulerY - (isMajor ? 2.5 : 1.5));
    ctx.lineTo(rx, rulerY + (isMajor ? 2.5 : 1.5));
    ctx.stroke();

    if (isMajor) {
      ctx.textAlign = 'center';
      ctx.fillText(`${x}`, rx, rulerY - 3.5);
    }
  }

  const rulerX = Math.max(8, bgX - 6);
  ctx.beginPath();
  ctx.moveTo(rulerX, bgY);
  ctx.lineTo(rulerX, bgY + bgH);
  ctx.stroke();

  for (let y = 0; y <= bgH; y += 50) {
    const ry = bgY + y;
    const isMajor = y % 100 === 0;
    ctx.beginPath();
    ctx.moveTo(rulerX - (isMajor ? 2.5 : 1.5), ry);
    ctx.lineTo(rulerX + (isMajor ? 2.5 : 1.5), ry);
    ctx.stroke();

    if (isMajor) {
      ctx.textAlign = 'right';
      ctx.fillText(`${y}`, rulerX - 3.5, ry + 2.5);
    }
  }

  ctx.restore();
}

/**
 * Draws the central vertical symmetry axis (discreet)
 */
function drawSymmetryAxis(ctx: CanvasRenderingContext2D, centerX: number, bgY: number, bgH: number) {
  ctx.save();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
  ctx.lineWidth = 0.5;
  ctx.setLineDash([2, 3]);

  ctx.beginPath();
  ctx.moveTo(centerX, bgY - 4);
  ctx.lineTo(centerX, bgY + bgH + 4);
  ctx.stroke();

  ctx.restore();
}

/**
 * Draws smart alignment guides
 */
function drawSmartGuides(ctx: CanvasRenderingContext2D, guides: SmartGuide[], canvasWidth?: number, canvasHeight?: number) {
  const cw = canvasWidth ?? ctx.canvas.width;
  const ch = canvasHeight ?? ctx.canvas.height;
  ctx.save();
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);

  guides.forEach((g) => {
    ctx.strokeStyle = g.color || (g.type === 'vertical' ? 'rgba(56, 189, 248, 0.75)' : 'rgba(236, 72, 153, 0.75)');
    ctx.beginPath();
    if (g.type === 'vertical') {
      ctx.moveTo(g.position, 0);
      ctx.lineTo(g.position, ch);
    } else {
      ctx.moveTo(0, g.position);
      ctx.lineTo(cw, g.position);
    }
    ctx.stroke();

    if (g.label) {
      ctx.save();
      ctx.setLineDash([]);
      ctx.font = 'bold 9px system-ui, -apple-system, sans-serif';
      const textMetrics = ctx.measureText(g.label);
      const textW = textMetrics.width;
      const textH = 14;

      if (g.type === 'vertical') {
        const lx = Math.min(cw - textW - 8, Math.max(4, g.position + 4));
        const ly = 16;
        // Pill background
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.beginPath();
        ctx.roundRect(lx - 4, ly - 10, textW + 8, textH, 4);
        ctx.fill();
        // Text
        ctx.fillStyle = '#ffffff';
        ctx.fillText(g.label, lx, ly);
      } else {
        const lx = 6;
        const ly = g.position - 4;
        // Pill background
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.beginPath();
        ctx.roundRect(lx - 2, ly - 10, textW + 8, textH, 4);
        ctx.fill();
        // Text
        ctx.fillStyle = '#ffffff';
        ctx.fillText(g.label, lx + 2, ly);
      }
      ctx.restore();
    }
  });

  ctx.restore();
}

/**
 * Draws Photoshop precision pixel grid
 */
function drawPhotoshopGrid(
  ctx: CanvasRenderingContext2D,
  bgX: number,
  bgY: number,
  bgWidth: number,
  bgHeight: number,
  gridSize: number = 20
) {
  ctx.save();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(0, 136, 204, 0.22)';
  ctx.setLineDash([1, 3]);

  // Vertical grid lines
  const startX = Math.floor(bgX / gridSize) * gridSize;
  const endX = bgX + bgWidth;
  for (let x = startX; x <= endX; x += gridSize) {
    if (x < bgX) continue;
    ctx.beginPath();
    ctx.moveTo(x + 0.5, bgY);
    ctx.lineTo(x + 0.5, bgY + bgHeight);
    ctx.stroke();
  }

  // Horizontal grid lines
  const startY = Math.floor(bgY / gridSize) * gridSize;
  const endY = bgY + bgHeight;
  for (let y = startY; y <= endY; y += gridSize) {
    if (y < bgY) continue;
    ctx.beginPath();
    ctx.moveTo(bgX, y + 0.5);
    ctx.lineTo(bgX + bgWidth, y + 0.5);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draws manual user-placed guides
 */
function drawUserGuides(ctx: CanvasRenderingContext2D, guides: UserGuide[], canvasWidth?: number, canvasHeight?: number) {
  const cw = canvasWidth ?? ctx.canvas.width;
  const ch = canvasHeight ?? ctx.canvas.height;
  ctx.save();
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);

  guides.forEach((g) => {
    // Photoshop cyan guide line
    ctx.strokeStyle = '#00e5ff';
    ctx.beginPath();
    if (g.type === 'vertical') {
      ctx.moveTo(g.position + 0.5, 0);
      ctx.lineTo(g.position + 0.5, ch);
    } else {
      ctx.moveTo(0, g.position + 0.5);
      ctx.lineTo(cw, g.position + 0.5);
    }
    ctx.stroke();

    // Position indicator badge along ruler edge
    ctx.save();
    ctx.setLineDash([]);
    ctx.font = '8px "JetBrains Mono", Menlo, monospace';
    const label = `${Math.round(g.position)}px`;
    const tw = ctx.measureText(label).width;

    if (g.type === 'vertical') {
      const lx = Math.min(cw - tw - 8, Math.max(4, g.position + 3));
      ctx.fillStyle = 'rgba(0, 229, 255, 0.9)';
      ctx.beginPath();
      ctx.roundRect(lx, 4, tw + 6, 12, 3);
      ctx.fill();
      ctx.fillStyle = '#000000';
      ctx.fillText(label, lx + 3, 13);
    } else {
      const ly = Math.min(ch - 4, Math.max(14, g.position - 3));
      ctx.fillStyle = 'rgba(0, 229, 255, 0.9)';
      ctx.beginPath();
      ctx.roundRect(4, ly - 10, tw + 6, 12, 3);
      ctx.fill();
      ctx.fillStyle = '#000000';
      ctx.fillText(label, 7, ly - 1);
    }
    ctx.restore();
  });

  ctx.restore();
}

/**
 * Interactive handles for dragging & resizing
 */
export const HANDLE_SIZE = 6;

export function getFocusHandles(focus: FocusZone): Record<ResizeHandle, { x: number; y: number }> {
  const { x, y, width: w, height: h } = focus;
  return {
    nw: { x, y },
    n: { x: x + w / 2, y },
    ne: { x: x + w, y },
    w: { x, y: y + h / 2 },
    e: { x: x + w, y: y + h / 2 },
    sw: { x, y: y + h },
    s: { x: x + w / 2, y: y + h },
    se: { x: x + w, y: y + h },
  };
}

function drawFocusSelectionHandles(ctx: CanvasRenderingContext2D, focus: FocusZone, isFramingMode = false) {
  const { x, y, width: w, height: h, borderRadius = 10 } = focus;

  ctx.save();

  if (isFramingMode) {
    // Mode recadrage actif : surbrillance cyan avec grille de cadrage interne
    ctx.strokeStyle = '#0088cc';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.roundRect(x - 1, y - 1, w + 2, h + 2, borderRadius + 1);
    ctx.stroke();
    ctx.setLineDash([]);

    // Grille interne des tiers pour assister l'alignement précis
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, borderRadius);
    ctx.clip();

    ctx.strokeStyle = 'rgba(0, 136, 204, 0.35)';
    ctx.lineWidth = 0.75;
    ctx.setLineDash([2, 3]);

    // 2 lignes verticales (tiers)
    ctx.beginPath();
    ctx.moveTo(x + w / 3, y);
    ctx.lineTo(x + w / 3, y + h);
    ctx.moveTo(x + (2 * w) / 3, y);
    ctx.lineTo(x + (2 * w) / 3, y + h);
    // 2 lignes horizontales (tiers)
    ctx.moveTo(x, y + h / 3);
    ctx.lineTo(x + w, y + h / 3);
    ctx.moveTo(x, y + (2 * h) / 3);
    ctx.lineTo(x + w, y + (2 * h) / 3);
    ctx.stroke();

    // Réticule central
    const cx = x + w / 2;
    const cy = y + h / 2;
    ctx.strokeStyle = 'rgba(0, 136, 204, 0.7)';
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy);
    ctx.lineTo(cx + 5, cy);
    ctx.moveTo(cx, cy - 5);
    ctx.lineTo(cx, cy + 5);
    ctx.stroke();

    ctx.restore();

    // Badge indicateur au-dessus
    const fmtOff = (val?: number) => {
      if (!val) return '0';
      const r = Math.round(val * 10) / 10;
      return `${r > 0 ? '+' : ''}${r}`;
    };
    const badgeText = `Recadrage actif : X: ${fmtOff(focus.sourceOffsetX)}px, Y: ${fmtOff(focus.sourceOffsetY)}px`;
    ctx.font = '600 8.5px system-ui, -apple-system, sans-serif';
    const textMetrics = ctx.measureText(badgeText);
    const badgeW = textMetrics.width + 12;
    const badgeH = 14;
    const badgeX = Math.round(x + (w - badgeW) / 2);
    const badgeY = Math.round(y - badgeH - 3);

    ctx.fillStyle = 'rgba(0, 136, 204, 0.95)';
    ctx.beginPath();
    ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 7);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, badgeX + badgeW / 2, badgeY + badgeH / 2 + 0.5);
  } else {
    // Mode standard : bordure pointillée discrète
    ctx.strokeStyle = 'rgba(0, 136, 204, 0.45)';
    ctx.lineWidth = 0.85;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.roundRect(x - 1, y - 1, w + 2, h + 2, borderRadius + 1);
    ctx.stroke();
    ctx.setLineDash([]);

    // Si un décalage interne est appliqué, afficher un micro-repère discret
    if ((focus.sourceOffsetX && focus.sourceOffsetX !== 0) || (focus.sourceOffsetY && focus.sourceOffsetY !== 0)) {
      ctx.fillStyle = 'rgba(0, 136, 204, 0.15)';
      ctx.beginPath();
      ctx.arc(x + w - 8, y + 8, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const handles = getFocusHandles(focus);
  const radius = 1.75;

  (Object.keys(handles) as ResizeHandle[]).forEach((handleKey) => {
    const pt = handles[handleKey];
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0088cc';
    ctx.lineWidth = 0.75;
    ctx.globalAlpha = 0.8;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });

  ctx.restore();
}

function hexToRgba(hex: string, alpha: number): string {
  let c = hex.replace('#', '');
  if (c.length === 3) {
    c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
  }
  const r = parseInt(c.substring(0, 2), 16) || 37;
  const g = parseInt(c.substring(2, 4), 16) || 70;
  const b = parseInt(c.substring(4, 6), 16) || 95;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * High-quality multi-step downsampler (bilinear mipmap pass).
 * Prevents severe aliasing, pixel skipping, and glyph disintegration
 * when downscaling high-resolution images (like Retina iPhone screenshots) by >2x.
 */
function drawImageHighQualityDownscale(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number
) {
  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;

  if (origW > dw * 1.5 && origH > dh * 1.5) {
    let curCanvas = document.createElement('canvas');
    curCanvas.width = origW;
    curCanvas.height = origH;
    let curCtx = curCanvas.getContext('2d');
    if (!curCtx) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, dx, dy, dw, dh);
      return;
    }

    curCtx.imageSmoothingEnabled = true;
    curCtx.imageSmoothingQuality = 'high';
    curCtx.drawImage(img, 0, 0, origW, origH);

    let curW = origW;
    let curH = origH;

    while (curW > dw * 2 && curH > dh * 2) {
      const nextW = Math.max(dw, Math.floor(curW / 2));
      const nextH = Math.max(dh, Math.floor(curH / 2));

      const nextCanvas = document.createElement('canvas');
      nextCanvas.width = nextW;
      nextCanvas.height = nextH;
      const nextCtx = nextCanvas.getContext('2d');
      if (!nextCtx) break;

      nextCtx.imageSmoothingEnabled = true;
      nextCtx.imageSmoothingQuality = 'high';
      nextCtx.drawImage(curCanvas, 0, 0, curW, curH, 0, 0, nextW, nextH);

      curCanvas = nextCanvas;
      curW = nextW;
      curH = nextH;
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(curCanvas, 0, 0, curW, curH, dx, dy, dw, dh);
  } else {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, dx, dy, dw, dh);
  }
}

/**
 * Safely clips source and destination coordinates to ensure drawImage never samples
 * out-of-bounds pixels, preventing canvas wrap-around, blank tiles, or browser-specific rendering bugs.
 */
function drawImageSafeClipped(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  imgW: number,
  imgH: number
) {
  if (sx + sw <= 0 || sy + sh <= 0 || sx >= imgW || sy >= imgH || sw <= 0 || sh <= 0) {
    return;
  }

  let clampSx = sx;
  let clampSy = sy;
  let clampSw = sw;
  let clampSh = sh;

  let clampDx = dx;
  let clampDy = dy;
  let clampDw = dw;
  let clampDh = dh;

  if (clampSx < 0) {
    const diff = -clampSx;
    const ratio = diff / clampSw;
    clampDx += clampDw * ratio;
    clampDw -= clampDw * ratio;
    clampSw -= diff;
    clampSx = 0;
  }

  if (clampSy < 0) {
    const diff = -clampSy;
    const ratio = diff / clampSh;
    clampDy += clampDh * ratio;
    clampDh -= clampDh * ratio;
    clampSh -= diff;
    clampSy = 0;
  }

  if (clampSx + clampSw > imgW) {
    const excess = (clampSx + clampSw) - imgW;
    const ratio = excess / clampSw;
    clampDw -= clampDw * ratio;
    clampSw = imgW - clampSx;
  }

  if (clampSy + clampSh > imgH) {
    const excess = (clampSy + clampSh) - imgH;
    const ratio = excess / clampSh;
    clampDh -= clampDh * ratio;
    clampSh = imgH - clampSy;
  }

  if (clampSw <= 0 || clampSh <= 0 || clampDw <= 0 || clampDh <= 0) {
    return;
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Multi-step high-quality downsampling if downscaling by > 1.5x (e.g. high-resolution mobile screenshots)
  // Prevents severe aliasing, pixel skipping, and jagged font edges
  if (clampSw > clampDw * 1.5 && clampSh > clampDh * 1.5) {
    let curCanvas = document.createElement('canvas');
    curCanvas.width = Math.max(1, Math.round(clampSw));
    curCanvas.height = Math.max(1, Math.round(clampSh));
    let curCtx = curCanvas.getContext('2d');
    if (curCtx) {
      curCtx.imageSmoothingEnabled = true;
      curCtx.imageSmoothingQuality = 'high';
      curCtx.drawImage(img, clampSx, clampSy, clampSw, clampSh, 0, 0, curCanvas.width, curCanvas.height);

      let curW = curCanvas.width;
      let curH = curCanvas.height;

      while (curW > clampDw * 2 && curH > clampDh * 2) {
        const nextW = Math.max(Math.round(clampDw), Math.floor(curW / 2));
        const nextH = Math.max(Math.round(clampDh), Math.floor(curH / 2));

        const nextCanvas = document.createElement('canvas');
        nextCanvas.width = nextW;
        nextCanvas.height = nextH;
        const nextCtx = nextCanvas.getContext('2d');
        if (!nextCtx) break;

        nextCtx.imageSmoothingEnabled = true;
        nextCtx.imageSmoothingQuality = 'high';
        nextCtx.drawImage(curCanvas, 0, 0, curW, curH, 0, 0, nextW, nextH);

        curCanvas = nextCanvas;
        curW = nextW;
        curH = nextH;
      }

      ctx.drawImage(curCanvas, 0, 0, curW, curH, clampDx, clampDy, clampDw, clampDh);
      return;
    }
  }

  ctx.drawImage(img, clampSx, clampSy, clampSw, clampSh, clampDx, clampDy, clampDw, clampDh);
}

/**
 * Draws the Callout Vignette (detached magnified bubble with 5px gap from screen,
 * custom rounded corners / circle, and realistic floor shadow).
 */
export function drawCalloutVignette(
  ctx: CanvasRenderingContext2D,
  image: LoadedImage | null,
  callout: CalloutVignette,
  bounds: { bgX: number; bgY: number; bgWidth: number; bgHeight: number; scale: number },
  options: {
    interactive?: boolean;
    selectedPart?: 'source' | 'vignette' | null;
    hoveredPart?: 'source' | 'vignette' | null;
  } = {}
) {
  if (!callout.enabled) return;

  const { bgX, bgY, bgHeight, scale } = bounds;
  const gap = callout.gap ?? 5; // 5px gap from screen border
  const vigW = callout.width || 100;
  const vigH = callout.height || vigW;
  const vigX = Math.round(bgX - gap - vigW); // Placed at 5px gap to the left of the screen border

  // La vignette est placée et fixe à 5px au-dessus du bord inférieur du screenshot
  const vigY = Math.round(bgY + bgHeight - vigH - 5);

  // Compute border radius (défaut 39px)
  const maxR = Math.min(vigW, vigH) / 2;
  const borderRadius = callout.shape === 'circle'
    ? maxR
    : Math.min(maxR, Math.max(0, callout.borderRadius ?? 39));

  // 1. Ombre portée descendante isolée (hors-canvas pour ne jamais altérer le screenshot)
  const showShadow = callout.showShadow !== false;
  if (showShadow) {
    const shadowDistance = callout.shadowDistance ?? callout.shadowOffsetY ?? 5; // 5px de distance
    const shadowBlur = callout.shadowBlur ?? callout.shadowSize ?? 2;
    const shadowOpacity = callout.shadowOpacity ?? 0.50;

    const pad = Math.ceil(shadowBlur * 2 + 10);
    const sCanvas = document.createElement('canvas');
    sCanvas.width = vigW + pad * 2;
    sCanvas.height = vigH + shadowDistance + pad * 2;
    const sCtx = sCanvas.getContext('2d');
    if (sCtx) {
      sCtx.shadowColor = `rgba(0, 0, 0, ${shadowOpacity})`;
      sCtx.shadowBlur = shadowBlur;
      sCtx.shadowOffsetX = 0;
      sCtx.shadowOffsetY = shadowDistance;

      sCtx.beginPath();
      sCtx.roundRect(pad, pad, vigW, vigH, borderRadius);
      sCtx.fillStyle = `rgba(0, 0, 0, ${shadowOpacity})`;
      sCtx.fill();

      // Nettoyer sur le canvas isolé pour ne laisser strictement QUE l'ombre descendante :
      sCtx.save();
      sCtx.globalCompositeOperation = 'destination-out';
      sCtx.fillStyle = '#000000';

      // 1) Effacer l'intérieur de la vignette
      sCtx.beginPath();
      sCtx.roundRect(pad, pad, vigW, vigH, borderRadius);
      sCtx.fill();

      // 2) Effacer toute bavure au-dessus du bord supérieur
      sCtx.fillRect(0, 0, sCanvas.width, pad);

      // 3) Effacer les bavures latérales sur la partie droite des flancs (au-dessus du début des arrondis inférieurs)
      const clearH = Math.max(0, vigH - borderRadius);
      sCtx.fillRect(0, pad, pad, clearH);
      sCtx.fillRect(pad + vigW, pad, pad, clearH);

      // 4) Effacer les coins supérieurs hors courbe
      sCtx.save();
      sCtx.beginPath();
      sCtx.rect(pad - 5, pad - 5, borderRadius + 5, borderRadius + 5);
      sCtx.roundRect(pad, pad, vigW, vigH, borderRadius);
      sCtx.clip('evenodd');
      sCtx.fillRect(pad - 5, pad - 5, borderRadius + 5, borderRadius + 5);
      sCtx.restore();

      sCtx.save();
      sCtx.beginPath();
      sCtx.rect(pad + vigW - borderRadius, pad - 5, borderRadius + 5, borderRadius + 5);
      sCtx.roundRect(pad, pad, vigW, vigH, borderRadius);
      sCtx.clip('evenodd');
      sCtx.fillRect(pad + vigW - borderRadius, pad - 5, borderRadius + 5, borderRadius + 5);
      sCtx.restore();

      sCtx.restore();

      // Dessiner l'ombre propre sur le canevas principal sans AUCUNE altération destructrice du screenshot
      ctx.drawImage(sCanvas, vigX - pad, vigY - pad);
    }
  }

  // 2. Draw Vignette body (clipped with rounded corners or circle)
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(vigX, vigY, vigW, vigH, borderRadius);
  ctx.clip();

  // Content: either custom uploaded HD icon or cropped screen section
  if (callout.customImage?.element && callout.customImage.element.complete) {
    // Custom HD image
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(callout.customImage.element, vigX, vigY, vigW, vigH);
  } else if (image) {
    // Cropped and magnified section from the screen
    const srcW = callout.sourceWidth || 40;
    const srcH = callout.sourceHeight || 40;
    const srcX = callout.sourceX;
    const srcY = callout.sourceY;

    // Convert source coords from composition to original image pixels
    const origSrcX = (srcX - bgX) / scale;
    const origSrcY = (srcY - bgY) / scale;
    const origSrcW = srcW / scale;
    const origSrcH = srcH / scale;

    const origImgW = image.originalWidth || image.element.naturalWidth || image.element.width;
    const origImgH = image.originalHeight || image.element.naturalHeight || image.element.height;

    // Ensure sample is within image boundaries so the vignette is fully covered with no edge gaps
    const safeOrigW = Math.min(origSrcW, origImgW);
    const safeOrigH = Math.min(origSrcH, origImgH);
    const safeOrigX = Math.max(0, Math.min(origImgW - safeOrigW, origSrcX));
    const safeOrigY = Math.max(0, Math.min(origImgH - safeOrigH, origSrcY));

    drawImageSafeClipped(
      ctx,
      image.element,
      safeOrigX,
      safeOrigY,
      safeOrigW,
      safeOrigH,
      vigX,
      vigY,
      vigW,
      vigH,
      origImgW,
      origImgH
    );
  }

  // Repères discrets dans la vignette pour un centrage parfait
  if (options.interactive !== false) {
    const vcx = Math.round(vigX + vigW / 2);
    const vcy = Math.round(vigY + vigH / 2);

    ctx.save();
    // Lignes axiales subtiles en pointillés
    ctx.strokeStyle = 'rgba(0, 136, 204, 0.22)';
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    ctx.moveTo(vigX, vcy);
    ctx.lineTo(vigX + vigW, vcy);
    ctx.moveTo(vcx, vigY);
    ctx.lineTo(vcx, vigY + vigH);
    ctx.stroke();

    // Réticule central discret (micro-croix avec halo blanc de contraste)
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(vcx - 6, vcy);
    ctx.lineTo(vcx + 6, vcy);
    ctx.moveTo(vcx, vcy - 6);
    ctx.lineTo(vcx, vcy + 6);
    ctx.stroke();

    ctx.strokeStyle = '#0088cc';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(vcx - 5, vcy);
    ctx.lineTo(vcx + 5, vcy);
    ctx.moveTo(vcx, vcy - 5);
    ctx.lineTo(vcx, vcy + 5);
    ctx.stroke();

    ctx.restore();
  }

  ctx.restore();

  // Note: Il ne doit jamais y avoir de bordure pour la vignette (exigence stricte)

  // 4. Interactive guides (Source target on screen + Vignette selection)
  if (options.interactive) {
    const isSourceSelected = options.selectedPart === 'source';
    const isSourceHovered = options.hoveredPart === 'source' && !isSourceSelected;
    const isVignetteSelected = options.selectedPart === 'vignette';
    const isVignetteHovered = options.hoveredPart === 'vignette' && !isVignetteSelected;

    // Draw Source Target on screen (viewfinder matching vignette shape and corner radius)
    // Styled in Fluorescent Neon Pink (#ff007f) with very fine dashed outline and micro crosshair
    const srcW = callout.sourceWidth || 40;
    const srcH = callout.sourceHeight || 40;
    const srcX = callout.sourceX;
    const srcY = callout.sourceY;
    
    // Exact same shape as vignette:
    // If circle: perfect circle (radius = min(srcW, srcH) / 2)
    // If rounded: corner radius proportional to vignette borderRadius or exact borderRadius clamped
    const maxSrcR = Math.min(srcW, srcH) / 2;
    const vigBaseW = callout.width || 100;
    const shapeRatio = srcW / (vigBaseW > 0 ? vigBaseW : 100);
    const srcRadius = callout.shape === 'circle'
      ? maxSrcR
      : Math.min(maxSrcR, Math.max(0, Math.round((callout.borderRadius ?? 16) * shapeRatio)));

    ctx.save();

    // 1. Contour très fin en pointillés rose fluo (#ff007f), sans voile intérieur
    ctx.strokeStyle = '#ff007f';
    ctx.lineWidth = 1;
    ctx.setLineDash([2.5, 2.5]);
    ctx.beginPath();
    ctx.roundRect(srcX, srcY, srcW, srcH, srcRadius);
    ctx.stroke();

    // 2. Croix centrale très fine en rose fluo (#ff007f)
    ctx.setLineDash([]);
    ctx.lineWidth = 1;
    const cX = Math.round(srcX + srcW / 2);
    const cY = Math.round(srcY + srcH / 2);
    ctx.beginPath();
    ctx.moveTo(cX - 4, cY); ctx.lineTo(cX + 4, cY);
    ctx.moveTo(cX, cY - 4); ctx.lineTo(cX, cY + 4);
    ctx.stroke();

    ctx.restore();

    // Draw Vignette selection frame
    if (isVignetteSelected || isVignetteHovered) {
      ctx.save();
      ctx.strokeStyle = isVignetteSelected ? '#0088cc' : '#38bdf8';
      ctx.lineWidth = isVignetteSelected ? 1.5 : 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.roundRect(vigX - 2, vigY - 2, vigW + 4, vigH + 4, borderRadius + 2);
      ctx.stroke();

      // Mini label
      ctx.setLineDash([]);
      ctx.fillStyle = '#0088cc';
      ctx.font = 'bold 8.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Vignette (5px)', vigX + vigW / 2, vigY - 5);
      ctx.restore();
    }
  }
}

