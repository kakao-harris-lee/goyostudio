import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';

export const colorModes = ['light'] as const;

const sage = {
  50: '#f1f5f3',
  100: '#e2eae6',
  200: '#c7d5ce',
  400: '#7d978b',
  600: '#4c655a',
  800: '#2e3d37',
};
const card = '#ffffff';
const line = '#e3e6e2';
const text = '#1f2422';
const textSecondary = '#5f6863';

const status = {
  success: ['#1f6f43', '#e7f4ec'],
  warning: ['#8a5a00', '#fff6e0'],
  error: ['#b42318', '#fdecec'],
  info: ['#255a7c', '#eef4f8'],
};

// 레이어(토스트·대화상자) 루트는 body의 줄바꿈 상속을 초기화한다
const wordWrap = { wordBreak: 'keep-all', overflowWrap: 'anywhere' };

const scale = { base: 17, ratio: 1.18 };
const fontSizes = {
  '--font-size-sm': '0.9375rem',
  '--font-size-base': '1.0625rem',
  '--font-size-lg': '1.25rem',
  '--font-size-xl': '1.5rem',
  '--font-size-2xl': '1.75rem',
};
const font = {
  family: 'Pretendard Variable',
  fallbacks: '-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif',
};

// 대화상자를 연 요소가 사라지면 Astryx가 조상에 임시 tabindex="-1"을 주고 포커스를 돌려, 큰 영역 전체에 링이 그려진다
const noTemporaryRing = { ':where([tabindex="-1"]):focus-visible': { outline: 'none' } };

export const goyoTheme = defineTheme({
  name: 'goyo',
  extends: neutralTheme,
  typography: { scale, body: font, heading: font },
  // neutral의 터치·좁은 화면 규칙이 본문을 16px로 되돌리므로 같은 조건으로 다시 덮는다
  adaptations: {
    rules: [
      {
        when: { pointer: 'coarse', width: { below: 'lg' } },
        value: { typography: { scale }, tokens: fontSizes },
      },
    ],
  },
  components: {
    stack: { base: noTemporaryRing },
    grid: { base: noTemporaryRing },
    list: { base: noTemporaryRing },
    'side-nav-item': {
      selected: { backgroundColor: sage[100], color: 'var(--color-text-accent)' },
    },
    button: {
      'variant:secondary': { backgroundColor: sage[100], color: sage[800] },
    },
    'toggle-button': {
      base: {
        boxShadow: 'inset 0 0 0 var(--border-width) var(--color-border-emphasized)',
        minWidth: 'var(--size-element-md)',
      },
      'isPressed:true': { backgroundColor: 'var(--color-accent)', color: 'var(--color-on-accent)' },
    },
    tab: {
      selected: { color: 'var(--color-text-accent)' },
    },
    // Text의 기본값 break-word는 flex 안의 최소 폭을 줄이지 않아, 공백 없는 긴 이름이 옆의 상태 표시를 밀어낸다
    text: { base: wordWrap },
    toast: { base: wordWrap },
    dialog: { base: wordWrap },
    token: {
      // 옆의 긴 글이 상태 표시를 말줄임으로 밀지 않게 한다
      base: { borderRadius: 'var(--radius-full)', flexShrink: '0' },
    },
    card: {
      base: noTemporaryRing,
      'variant:seal': {
        backgroundColor: 'var(--color-success-muted)',
        borderColor: 'transparent',
        borderRadius: 'var(--radius-full)',
      },
    },
    'radio-list-item': {
      base: { minHeight: 'var(--size-element-md)' },
    },
    'list-item': {
      base: { minHeight: 'var(--size-element-md)' },
    },
  },
  tokens: {
    ...fontSizes,

    '--color-accent': sage[600],
    '--color-accent-muted': sage[100],
    '--color-on-accent': card,
    '--color-text-accent': sage[600],
    '--color-icon-accent': sage[600],

    '--color-background-body': '#f6f7f5',
    '--color-background-surface': card,
    '--color-background-card': card,
    '--color-background-popover': card,
    '--color-background-muted': sage[50],

    '--color-border': line,
    '--color-border-emphasized': sage[200],
    '--color-border-control': sage[400],

    '--color-text-primary': text,
    '--color-text-secondary': textSecondary,
    '--color-icon-primary': text,
    '--color-icon-secondary': textSecondary,

    '--color-success': status.success[0],
    '--color-text-success': status.success[0],
    '--color-success-muted': status.success[1],
    '--color-on-success': card,
    '--color-on-success-muted': status.success[0],

    '--color-warning': status.warning[0],
    '--color-text-warning': status.warning[0],
    '--color-warning-muted': status.warning[1],
    '--color-on-warning': card,
    '--color-on-warning-muted': status.warning[0],

    '--color-error': status.error[0],
    '--color-text-error': status.error[0],
    '--color-error-muted': status.error[1],
    '--color-on-error': card,
    '--color-on-error-muted': status.error[0],

    '--color-info': status.info[0],
    '--color-text-info': status.info[0],
    '--color-info-muted': status.info[1],
    '--color-on-info': card,
    '--color-on-info-muted': status.info[0],

    '--color-background-green': status.success[1],
    '--color-text-green': status.success[0],
    '--color-background-yellow': status.warning[1],
    '--color-text-yellow': status.warning[0],
    '--color-background-red': status.error[1],
    '--color-text-red': status.error[0],
    '--color-background-blue': status.info[1],
    '--color-text-blue': status.info[0],

    '--radius-element': '0.875rem',
    '--radius-container': '1rem',

    '--size-element-sm': '2.75rem',
    '--size-element-md': '2.75rem',
    '--size-element-lg': '3.25rem',
  },
});
