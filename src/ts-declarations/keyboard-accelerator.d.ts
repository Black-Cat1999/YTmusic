declare module 'keyboardevent-from-electron-accelerator' {
  export interface KeyEvent {
    key?: string;
    code?: string;
    shiftKey?: boolean;
    ctrlKey?: boolean;
    altKey?: boolean;
    metaKey?: boolean;
  }

  export function toKeyEvent(accelerator: string): KeyEvent;
}

declare module 'keyboardevents-areequal' {
  export default function keyEventAreEqual(a: object, b: object): boolean;
}
