import { createContext, useContext } from "react";
import { NO_NAMES, type Names } from "./toolSummary.ts";

/**
 * What the parts of the chat ask of each other, where they are not side by side: the card of a
 * failure opens the bubble of the model, a new conversation puts the cursor in the input box.
 * `ChatPanel` gives it; outside the chat nothing happens.
 */
export interface ChatUi {
  /** Puts the cursor in the box people write new messages in. */
  focusInput(): void;
  /**
   * Goes to the services to connect, which the chat shows while there is none, or to the key that
   * one lacks. False where the chat shows neither.
   */
  openSetup(): boolean;
  /** Opens the bubble of the model, on the models that see pictures where asked. */
  openModels(request?: { readonly pictures?: boolean }): void;
  /** Shows a turn, at what waits for people in it ("等你允许改 3 处 ↓"), which gets the focus. */
  scrollToWait(task: string): void;
  /** Changes the name of the conversation shown, in its title; the focus comes back to the box. */
  rename(): void;
}

const NOTHING: ChatUi = {
  focusInput: () => {},
  openSetup: () => false,
  openModels: () => {},
  scrollToWait: () => {},
  rename: () => {},
};

export const ChatUiContext = createContext<ChatUi>(NOTHING);

export const useChatUi = (): ChatUi => useContext(ChatUiContext);

/**
 * What the project calls its objects. It changes with every change of the project, so only what is
 * open and says those names takes it from here: turns that are folded are not drawn again for it.
 */
export const NamesContext = createContext<Names>(NO_NAMES);

export const useNames = (): Names => useContext(NamesContext);
