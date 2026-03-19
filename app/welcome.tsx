import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';

export default function WelcomeScreen() {
    const router = useRouter();

    return (
        <View style={styles.container}>
            <Text style={styles.title}>Welcome to Bubble</Text>

            <TouchableOpacity
                style={styles.button}
                onPress={() => router.push('/')}
            >
                <Text style={styles.buttonText}>Add Friends</Text>
            </TouchableOpacity>

            <TouchableOpacity
                style={styles.button}
                onPress={() => router.push('/')}
            >
                <Text style={styles.buttonText}>Take me to my Personal Bubble</Text>
            </TouchableOpacity>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, justifyContent: 'center', padding: 20, backgroundColor: '#000' },
    title: { color: '#FFF', fontSize: 28, marginBottom: 30 },

    button: {
        backgroundColor: '#FFF',
        padding: 16,
        borderRadius: 12,
        marginBottom: 10
    },

    buttonSecondary: {
        backgroundColor: '#333',
        padding: 16,
        borderRadius: 12
    },

    buttonText: {
        textAlign: 'center',
        fontWeight: '700'
    }
});