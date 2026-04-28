import { Linking, Platform, ActionSheetIOS } from 'react-native';

export type LaunchTarget = { name: string; lat: number; lon: number };

const appleUrl = (t: LaunchTarget) =>
    `http://maps.apple.com/?q=${encodeURIComponent(t.name)}&ll=${t.lat},${t.lon}`;
const googleAppUrl = (t: LaunchTarget) =>
    `comgooglemaps://?q=${encodeURIComponent(t.name)}&center=${t.lat},${t.lon}`;
const webUrl = (t: LaunchTarget) =>
    `https://www.google.com/maps/search/?api=1&query=${t.lat},${t.lon}`;

export async function openInMaps(target: LaunchTarget): Promise<void> {
    const apple = appleUrl(target);
    const googleApp = googleAppUrl(target);
    const web = webUrl(target);

    const [appleOk, googleOk] = await Promise.all([
        Linking.canOpenURL(apple).catch(() => false),
        Linking.canOpenURL(googleApp).catch(() => false),
    ]);

    if (appleOk && googleOk && Platform.OS === 'ios') {
        return new Promise<void>((resolve) => {
            ActionSheetIOS.showActionSheetWithOptions(
                { options: ['Apple Maps', 'Google Maps', 'Cancel'], cancelButtonIndex: 2 },
                async (idx) => {
                    if (idx === 0) await Linking.openURL(apple);
                    else if (idx === 1) await Linking.openURL(googleApp);
                    resolve();
                },
            );
        });
    }
    if (appleOk) {
        await Linking.openURL(apple);
        return;
    }
    if (googleOk) {
        await Linking.openURL(googleApp);
        return;
    }
    await Linking.openURL(web);
}
