const dismissers: (() => void)[] = [];

export const keepMemberToast = (dismiss: () => void) => void dismissers.push(dismiss);

export const dismissMemberToasts = () => dismissers.splice(0).forEach((dismiss) => dismiss());
