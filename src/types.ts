/**
 * Types for the Focus technical visual procedure generator
 */

export type AppTheme = 'light' | 'dark' | 'gta6';

export interface FocusZone {
  id: string;
  name: string; // e.g., "Focus 1", "Empreintes"
  // Geometry on the composition canvas
  x: number;
  y: number;
  width: number;
  height: number;
  orientation?: 'horizontal' | 'vertical'; // default 'horizontal' (240x50) or 'vertical' (50x240)
  
  // Magnification & Source sampling
  zoom: number; // e.g., 1.0 to 3.5 (default: 1.4)
  
  // Source area offset relative to the focus center
  sourceOffsetX: number;
  sourceOffsetY: number;
  
  // Visual styling
  borderWidth: number; // in points/pixels (default: 2)
  borderColor: string; // default: #25465F
  borderRadius: number; // rounded corners in pixels (default: 12)
  backgroundColor?: string; // background fill behind the focused screenshot (default: '#ffffff', or 'transparent')
  
  // Step Number Badge (Ex: "3" - odd left, even right)
  stepNumber: number; // 1, 2, 3...
  showStepBadge: boolean; // default true
  badgePosition: 'auto' | 'left' | 'right'; // 'auto': odd=left, even=right
  badgeColor?: string; // default: #25465F
  
  // Depth / Shadow (Ombre portée: opacité 30%, angle 90°, distance 2px, taille 2px, #25465F)
  hasShadow?: boolean; // default true
  shadowColor?: string; // default: #25465F
  shadowOpacity?: number; // default: 0.30 (30%)
  shadowAngle?: number; // default: 90 (90°)
  shadowDistance?: number; // default: 2 (2px)
  shadowSize?: number; // default: 2 (2px)
  shadowBlur?: number; // default 2
  shadowOffsetX?: number; // default 0
  shadowOffsetY?: number; // default 2
  
  // Optional leader / callout line if displaced from original position
  showLeaderLine?: boolean;

  // Optional alternate screenshot specifically for this focus zone (preserving zoom & framing characteristics)
  customImage?: {
    dataUrl: string;
    name: string;
    element?: HTMLImageElement;
    originalWidth?: number;
    originalHeight?: number;
  };
}

export interface SmartGuide {
  type: 'vertical' | 'horizontal';
  position: number;
  label?: string;
  color?: string;
}

export interface ContainerStyle {
  borderRadius: number; // Always 0 (coins droits sans arrondi)
  showShadow: boolean; // default: true
  shadowBlur: number; // default: 20
  borderWidth: number; // default: 1
  borderColor: string; // default: rgba(37, 70, 95, 0.3)
}

export interface AnnotationArrow {
  id: string;
  focusId: string;
  visible: boolean;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  color: string;
  width: number;
  label?: string;
}

export type BlurType = 'gaussian' | 'frosted' | 'pixelate' | 'smoked';

export interface BlurZone {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  blurRadius: number; // in pixels (intensity), e.g. 12
  borderRadius?: number; // e.g. 4
  blurType?: BlurType; // 'gaussian' | 'frosted' | 'pixelate' | 'smoked' (default 'gaussian')
  opacity?: number; // 0 to 1, default 1.0 (100%)
  pixelSize?: number; // for pixelate mode
  layer?: 'above' | 'below'; // 'above' = au-dessus de la zone focus (défaut), 'below' = derrière la zone focus
}

export interface MaskMultiplier {
  enabled: boolean;
  cols: number; // Number of columns, e.g. 2
  rows: number; // Number of rows, e.g. 2 (2x2 = 4 shapes)
  gapX: number; // Horizontal gap between shapes in px, e.g. 10
  gapY: number; // Vertical gap between shapes in px, e.g. 10
}

export interface MaskShape {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number; // rotation in degrees, e.g. -180 to 180 (default 0)
  color: string; // #25465F by default
  opacity?: number; // 0 to 1, default 1
  borderRadius?: number; // default 13 (coins arrondis de 13px)
  borderWidth?: number; // 0, 1, 2, etc.
  borderColor?: string;
  borderStyle?: 'solid' | 'dashed' | 'dotted';
  layer?: 'above' | 'below'; // 'above' = au-dessus de la zone focus (défaut), 'below' = derrière la zone focus
  multiplier?: MaskMultiplier;
  clipImage?: {
    dataUrl: string;
    name: string;
    element?: HTMLImageElement;
    scale?: number;
    offsetX?: number;
    offsetY?: number;
  };
}

export interface TriangleShape {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number; // default 15px
  height: number; // default 13px
  rotation?: number; // custom angle in degrees (default 0)
  color: string; // default #25465F or #ffffff
  direction: 'up' | 'down' | 'left' | 'right'; // default 'up'
  borderWidth?: number;
  borderColor?: string;
  opacity?: number; // 0 to 1
}

export interface CalloutVignette {
  enabled: boolean;
  // Source sampling on the screen
  sourceX: number; // position on screen in composition coords (left)
  sourceY: number; // top
  sourceCenterX?: number; // persistent absolute sub-pixel center anchor X
  sourceCenterY?: number; // persistent absolute sub-pixel center anchor Y
  sourceWidth: number; // sampling diameter/size (default 27px pour un zoom de 3.7x)
  sourceHeight: number;
  sourceZoom?: number; // default 1.0 (fine-tuning crop zoom)

  // Vignette geometry (placed 5px from left edge of screen: x = bgX - 5 - width)
  width: number; // diameter / size (default 100px)
  height: number;
  offsetY: number; // vertical position in composition coords
  gap: number; // distance in px from screen border (default 5px)
  alignBottom?: boolean; // strictly aligned to the bottom of the screenshot (default true)
  
  // Styling
  shape: 'circle' | 'rounded'; // circle or custom rounded rectangle
  borderRadius: number; // default 39px (0 to 50px)
  borderWidth: number; // default 0 or 2
  borderColor: string; // default '#ffffff' or '#25465F'
  
  // Drop shadow behind vignette (désactivée)
  showShadow?: boolean; // default false
  shadowDistance?: number;
  shadowSize?: number;
  shadowBlur?: number;
  shadowOpacity?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  
  // Floor shadow (legacy compatibility)
  showFloorShadow?: boolean;
  floorShadowBlur?: number;
  floorShadowOpacity?: number;
  floorShadowOffsetY?: number;
  
  // Optional custom image replacement (HD icon)
  customImage?: {
    dataUrl: string;
    element?: HTMLImageElement;
  };
}

export interface UserGuide {
  id: string;
  type: 'horizontal' | 'vertical';
  position: number; // pixel position along the axis
  label?: string;
}

export interface GlobalStyleSettings {
  bgTintColor: string; // default #25465F
  bgTintOpacity: number; // default 0.50 (50%)
  exportScale: 1 | 2 | 3; // 1x, 2x (HD), 3x (4K)
  container: ContainerStyle;
  workspaceWidth: number; // Width of the Photoshop-style canvas workspace (up to 500px max)
  showRulers: boolean;
  showHandles: boolean;
  showGuides: boolean;
  snapToGuides?: boolean; // Snap to guides and screen borders (default: true)
  showGrid?: boolean; // Grille de précision Photoshop
  gridSize?: number; // Taille de la grille en pixels (ex: 10 ou 20px, défaut 20)
  snapPrecision?: 'normal' | 'high'; // Sensibilité d'aimantation
  previewHD: boolean;
  nudgeStep?: number; // Pas de déplacement des flèches en px (0.1, 0.5, 1, 5, 10, défaut: 1)
}

export interface DetectedElement {
  id: string;
  label: string; // e.g. "Bouton", "Ligne de menu", "Icône", "Champ texte"
  type: 'button' | 'menu-item' | 'icon' | 'text' | 'input' | 'card';
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
}

export interface LoadedImage {
  name: string;
  element: HTMLImageElement;
  dataUrl: string;
  originalWidth: number;
  originalHeight: number;
  displayWidth: number;
  displayHeight: number;
  scaleFactor: number; // displayHeight / originalHeight
}

export interface CompositionDimensions {
  width: number;
  height: number; // strictly <= 490px
  scale: number;
  imageX: number;
  imageY: number;
}

export type ResizeHandle = 
  | 'nw' | 'n' | 'ne' 
  | 'w' | 'e' 
  | 'sw' | 's' | 'se';

export interface DragState {
  isDragging: boolean;
  isResizing: boolean;
  handle: ResizeHandle | null;
  focusId: string;
  startX: number;
  startY: number;
  initialFocus: FocusZone;
  initialArrow?: AnnotationArrow;
}

export interface MultiSelectionState {
  focusIds: string[];
  blurIds: string[];
  maskIds: string[];
  triangleIds: string[];
}

export interface MultiDragState {
  startX: number;
  startY: number;
  focuses: { id: string; initialX: number; initialY: number }[];
  blurs: { id: string; initialX: number; initialY: number }[];
  masks: { id: string; initialX: number; initialY: number }[];
  triangles: { id: string; initialX: number; initialY: number }[];
}

