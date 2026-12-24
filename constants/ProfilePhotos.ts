// Profile par ab purani photos nahi, app ka logo dikhta hai.
// List ki lambai wahi hai taaki saved profile_picture_index na toote.
const logo = require('@/assets/images/logo2.png');

export const profilePics = Array.from({ length: 20 }, () => logo);

export const PROFILE_PICTURE_COUNT = profilePics.length;
