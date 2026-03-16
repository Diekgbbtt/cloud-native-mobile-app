import React, { createContext, useContext, useState, useEffect } from 'react';

// 1. IMPORT YOUR JSON
import authPayload from '@/data/profile.json';

const AuthContext = createContext<any>(null);

export function useAuth() {
    return useContext(AuthContext);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [user, setUser] = useState<any>(null);
    const [isLoading, setIsLoading] = useState(true);

    useEffect(() => {
        // Simulate checking the database on app launch
        setTimeout(() => {
            // 2. CHECK THE JSON FILE
            if (authPayload.isAuthenticated && authPayload.profile) {
                setUser(authPayload.profile); // Logs them in automatically
            } else {
                setUser(null); // Keeps them on the login screen
            }
            setIsLoading(false);
        }, 1200); // Short loading screen delay
    }, []);

    const signIn = () => {
        setIsLoading(true);
        // Simulate an API call when the user clicks "Sign In"
        setTimeout(() => {
            // We just grab the profile from the JSON to simulate a successful login
            setUser(authPayload.profile);
            setIsLoading(false);
        }, 1000);
    };

    const signOut = () => {
        // Clears the user from active memory (kicking them back to login)
        setUser(null);
    };

    return (
        <AuthContext.Provider value={{ user, isLoading, signIn, signOut }}>
            {children}
        </AuthContext.Provider>
    );
}