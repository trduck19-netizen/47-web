export type AppDialogKind = 'confirm' | 'alert' | 'prompt';

export interface AppDialogOptions {
  title?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  defaultValue?: string;
  placeholder?: string;
  tone?: 'default' | 'danger' | 'warning';
}

export interface AppDialogRequest {
  id: number;
  kind: AppDialogKind;
  message: string;
  title?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  defaultValue?: string;
  placeholder?: string;
  tone?: 'default' | 'danger' | 'warning';
  resolve: (value: boolean | string | null | undefined) => void;
}

type HostListener = (request: AppDialogRequest | null) => void;

let nextDialogId = 1;
const hostStack: HostListener[] = [];
const dialogQueue: AppDialogRequest[] = [];
let activeDialog: AppDialogRequest | null = null;

function notifyHosts(): void {
  const activeHost = hostStack.length > 0 ? hostStack[hostStack.length - 1] : null;
  for (const listener of hostStack) {
    listener(listener === activeHost ? activeDialog : null);
  }
}

function pumpQueue(): void {
  if (activeDialog || dialogQueue.length === 0) {
    notifyHosts();
    return;
  }
  if (hostStack.length === 0) {
    // No UI host mounted (e.g. non-DOM test runtime): fail closed without native browser dialogs.
    while (dialogQueue.length > 0) {
      const req = dialogQueue.shift()!;
      if (req.kind === 'confirm') req.resolve(false);
      else if (req.kind === 'prompt') req.resolve(null);
      else req.resolve(undefined);
    }
    return;
  }
  activeDialog = dialogQueue.shift() || null;
  notifyHosts();
}

export function subscribeAppDialog(listener: HostListener): () => void {
  hostStack.push(listener);
  if (!activeDialog && dialogQueue.length > 0) {
    pumpQueue();
  } else {
    notifyHosts();
  }

  return () => {
    const idx = hostStack.lastIndexOf(listener);
    if (idx !== -1) {
      hostStack.splice(idx, 1);
    }
    notifyHosts();
  };
}

export function resolveActiveAppDialog(
  id: number,
  value: boolean | string | null | undefined
): void {
  if (!activeDialog || activeDialog.id !== id) return;
  const current = activeDialog;
  activeDialog = null;
  current.resolve(value);
  pumpQueue();
}

export function appConfirm(
  message: string,
  options?: AppDialogOptions
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    dialogQueue.push({
      id: nextDialogId++,
      kind: 'confirm',
      message: String(message ?? ''),
      ...options,
      resolve: (value) => resolve(Boolean(value)),
    });
    pumpQueue();
  });
}

export function appAlert(
  message: string,
  options?: AppDialogOptions
): Promise<void> {
  return new Promise<void>((resolve) => {
    dialogQueue.push({
      id: nextDialogId++,
      kind: 'alert',
      message: String(message ?? ''),
      ...options,
      resolve: () => resolve(),
    });
    pumpQueue();
  });
}

export function appPrompt(
  message: string,
  defaultValueOrOptions?: string | AppDialogOptions,
  extraOptions?: AppDialogOptions
): Promise<string | null> {
  const options: AppDialogOptions =
    typeof defaultValueOrOptions === 'string'
      ? { ...extraOptions, defaultValue: defaultValueOrOptions }
      : { ...defaultValueOrOptions, ...extraOptions };

  return new Promise<string | null>((resolve) => {
    dialogQueue.push({
      id: nextDialogId++,
      kind: 'prompt',
      message: String(message ?? ''),
      ...options,
      resolve: (value) => resolve(typeof value === 'string' ? value : null),
    });
    pumpQueue();
  });
}
