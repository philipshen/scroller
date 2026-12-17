import { createContext } from 'react';

/**
 * Given by an open story to what is inside it: scroll so that a text box
 * (a reply being written in the comments) sits just above the keyboard.
 */
export const RevealInput = createContext<((input: unknown) => void) | null>(null);
