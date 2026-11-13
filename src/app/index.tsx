import React from 'react';
import { View } from 'react-native';
import { useAuth } from '@/Context/AuthContext';
import { useAppTheme } from '@/Theme/ThemeProvider';
import { HomeScreen } from './Screen/HomePage';

export default function App() {
	const { status } = useAuth();
	const { colors } = useAppTheme();
	// Signed out: Home (and its stories) is never drawn, not even for the moment before the app moves
	// to Login.
	if (status !== 'signedIn') return <View style={{ flex: 1, backgroundColor: colors.background }} />;
	return <HomeScreen />;
}
