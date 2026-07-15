export interface InputDialogRequest {
  title: string;
  label: string;
  value?: string;
  confirmText?: string;
}

interface InputDialogEventDetail extends InputDialogRequest {
  resolve(value: string | null): void;
}

export const INPUT_DIALOG_EVENT = "zphyr-input-dialog";

export function requestAppInput(request: InputDialogRequest): Promise<string | null> {
  return new Promise((resolve) => {
    window.dispatchEvent(
      new CustomEvent<InputDialogEventDetail>(INPUT_DIALOG_EVENT, {
        detail: { ...request, resolve },
      }),
    );
  });
}

export type { InputDialogEventDetail };
