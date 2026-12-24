/** Whether a name is one of this very computer. */
export const isThisComputer = (hostname: string): boolean =>
  /^(?:localhost|.*\.localhost|127\.[\d.]+|\[::1\])$/.test(hostname);

const NEARBY =
  /^(?:localhost|.+\.(?:localhost|local|lan)|(?:127|10)\.[\d.]+|192\.168\.[\d.]+|172\.(?:1[6-9]|2\d|3[01])\.[\d.]+|\[(?:::1|f[cde][\da-f:]+)\])$/;

/**
 * Whether a name or an address is, by its looks, of this computer or of the network around it,
 * where servers of one's own are, without https. A name of one word always is.
 */
export const isNearby = (hostname: string): boolean =>
  !/[.:]/.test(hostname) || NEARBY.test(hostname);
