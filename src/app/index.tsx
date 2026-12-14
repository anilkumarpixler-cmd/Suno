import React, { useRef } from 'react';
import { View } from 'react-native';
import { useApp } from '@/Context/AppContext';
import { useAuth } from '@/Context/AuthContext';
import { useAppTheme } from '@/Theme/ThemeProvider';
import { TabPager, type TabPage } from '@/components/Common/TabPager';
import { RootScreen } from '@/Types';
import { HomeScreen } from './Screen/HomePage';
import { SearchScreen } from './Screen/SearchPage';
import { VoicesScreen } from './Screen/VoicePage';
import { CreateStoryScreen } from './Screen/CreateStoryPage';
import { ProfileScreen } from './Screen/ProfilePage';

// The 5 tabs, in the tab bar's order. All of them live on this route; a swipe moves between them.
const TAB_SCREENS: RootScreen[] = ['Home', 'Search', 'Voices', 'Create', 'Profile'];
const TAB_PAGES: TabPage[] = [
	{ key: 'Home', Page: HomeScreen },
	{ key: 'Search', Page: SearchScreen },
	{ key: 'Voices', Page: VoicesScreen },
	{ key: 'Create', Page: CreateStoryScreen },
	{ key: 'Profile', Page: ProfileScreen },
];

const tabIndexOf = (screen: RootScreen) =>
	TAB_SCREENS.indexOf(screen === 'GenerationLoader' ? 'Create' : screen);

export default function App() {
	const { status } = useAuth();
	const { colors } = useAppTheme();
	const { currentScreen, setCurrentScreen } = useApp();
	// Leaving for another page (Now Playing, Settings…): the last tab stays while this one fades out.
	const lastTabRef = useRef(0);
	const tabIndex = tabIndexOf(currentScreen);
	if (tabIndex >= 0) lastTabRef.current = tabIndex;
	// Signed out: Home (and its stories) is never drawn, not even for the moment before the app moves
	// to Login.
	if (status !== 'signedIn') return <View style={{ flex: 1, backgroundColor: colors.background }} />;
	return (
		<TabPager
			pages={TAB_PAGES}
			index={lastTabRef.current}
			onSettle={(page) => setCurrentScreen(TAB_SCREENS[page])}
		/>
	);
}
