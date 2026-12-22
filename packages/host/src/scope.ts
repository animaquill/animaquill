/**
 * What the names of everything the editor keeps in the browser begin with: every database, every
 * key of the local storage, every lock and every channel between windows gets its name through
 * `scoped`, so that nothing else of the same site ever takes one of them. What people have in their
 * browsers goes by these names: they never change.
 */
export const STORAGE_SCOPE = "aq-offline-";

/** A name of something the browser keeps. */
export const scoped = (name: string): string => STORAGE_SCOPE + name;

/**
 * Keys of the local storage that are this computer's: the relays of AI tools on this computer people
 * allowed, and the ports tests move them to.
 */
export const RELAY_TRUST_KEY = "animaquill.mcp.relays";
export const RELAY_PORTS_KEY = "animaquill.mcp.ports";
