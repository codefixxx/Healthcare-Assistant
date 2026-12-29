export type BaymaxExpression =
  | 'neutral'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'empathetic'
  | 'concerned'
  | 'happy'
  | 'scanning';

export type ChestPanelMode =
  | 'waveform'
  | 'pain_scale'
  | 'breathing'
  | 'care_summary';

export interface CareSummary {
  mainConcern: string;
  painLevel: number | null;
  severity: 'mild' | 'moderate' | 'urgent';
  immediateSteps: string[];
  whenToSeekHelp: string;
}

export interface BaymaxResponse {
  speech: string;
  expression: Exclude<BaymaxExpression, 'listening' | 'thinking' | 'speaking'>;
  chestPanel: ChestPanelMode;
  detectedPainLevel?: number | null;
  careSummary?: CareSummary | null;
  isClosing?: boolean;
}

export interface ChatTurn {
  role: 'user' | 'baymax';
  text: string;
  timestamp: number;
  expression?: BaymaxExpression;
}
