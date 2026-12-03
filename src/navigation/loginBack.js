export function goBackFromLogin(navigation) {
  if (navigation.canGoBack()) {
    navigation.goBack();
    return;
  }

  navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
}

export function handleLoginHardwareBack(navigation) {
  goBackFromLogin(navigation);
  return true;
}
