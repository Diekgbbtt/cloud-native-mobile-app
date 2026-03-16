import {Tabs, useRouter} from "expo-router";
import {Ionicons} from "@expo/vector-icons";

export default function TabLayout() {
    const router = useRouter();
    return (
        <Tabs
            screenOptions={{
                tabBarActiveTintColor: "#FFFFFF",
                tabBarStyle: {
                    backgroundColor: "#000000",
                    borderTopWidth: 0,
                    elevation: 0,
                    shadowOpacity: 0,

                },
                headerShown: false,
                headerShadowVisible: false,
                headerTintColor: "#FFFFFF",
                headerStyle: {
                    backgroundColor: "#000000"
                },
            }}>
            <Tabs.Screen name="index" options={{title: "Bubble", tabBarIcon: ({ color, focused }) => (
                    <Ionicons name={focused ? 'home-sharp' : 'home-outline'} color={color} size={24} />
                ),}} />
            <Tabs.Screen name="Feed" options={{title: "Feed", tabBarIcon: ({ color, focused }) => (
                    <Ionicons name={focused ? 'albums-sharp' : 'albums-outline'} color={color} size={24}/>
                ),}} />
            <Tabs.Screen name="Create" options={{title: "Create", tabBarIcon: ({ color, focused }) => (
                    <Ionicons name={focused ? 'add-circle-sharp' : 'add-circle-outline'} color={color} size={24}/>
                ),}} />
            <Tabs.Screen name="Discover" options={{title: "Discover", tabBarIcon: ({ color, focused }) => (
                    <Ionicons name={focused ? 'map-sharp' : 'map-outline'} color={color} size={24}/>
                ),}} />
            <Tabs.Screen name="Chats" options={{title: "Chats", tabBarIcon: ({ color, focused }) => (
                    <Ionicons name={focused ? 'chatbubbles-sharp' : 'chatbubbles-outline'} color={color} size={24}/>
                ),}} />

        </Tabs>
    )
}
