/** Only the Web has a code that can be forgotten: on the iPhone iOS always offers the phone passcode. */
export const canEraseForForgottenCode = false;
export async function eraseForForgottenCode(_onBlocked: () => void) {}
