import 'react-native-get-random-values';
import React, { createContext, useContext, useState, useEffect } from 'react';
import { Alert } from 'react-native';
import {
    CognitoIdentityProviderClient,
    InitiateAuthCommand,
    SignUpCommand,
    AdminConfirmSignUpCommand
} from "@aws-sdk/client-cognito-identity-provider";

const LOCAL_IP = "localhost";
const CLIENT_ID = process.env.EXPO_PUBLIC_COGNITO_CLIENT_ID;
const USER_POOL_ID = process.env.EXPO_PUBLIC_COGNITO_USER_POOL_ID;

const cognitoClient = new CognitoIdentityProviderClient({
    region: "eu-west-3",
    endpoint: `http://${LOCAL_IP}:4566`,
    credentials: { accessKeyId: "test", secretAccessKey: "test" }
});

const AuthContext = createContext<any>(null);

export function useAuth() { return useContext(AuthContext); }

export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [user, setUser] = useState<any>(null);
    const [isLoading, setIsLoading] = useState(false);

    useEffect(() => { setIsLoading(false); }, []);

    const signIn = async (usernameOrEmail: string, password: string) => {
        setIsLoading(true);
        try {
            const command = new InitiateAuthCommand({
                AuthFlow: "USER_PASSWORD_AUTH",
                ClientId: CLIENT_ID,
                AuthParameters: { USERNAME: usernameOrEmail, PASSWORD: password },
            });
            const response = await cognitoClient.send(command);
            const token = response.AuthenticationResult?.IdToken;
            setUser({ username: usernameOrEmail, token });
            return { success: true };

        } catch (error: any) {
            console.error("Login failed:", error);

            // THE FIX: Catch BOTH standard Cognito errors AND LocalStack's specific text
            if (
                error.name === "UserNotConfirmedException" ||
                (error.name === "NotAuthorizedException" && error.message?.includes("UNCONFIRMED"))
            ) {
                return { success: false, needsVerification: true };
            }

            Alert.alert("Login Failed", error.message);
            return { success: false };
        } finally {
            setIsLoading(false);
        }
    };

    const signUp = async (username: string, email: string, password: string) => {
        setIsLoading(true);
        try {
            const command = new SignUpCommand({
                ClientId: CLIENT_ID,
                Username: username,
                Password: password,
                UserAttributes: [{ Name: "email", Value: email }]
            });
            await cognitoClient.send(command);
            Alert.alert("Success!", "Account created. Please log in to verify.");
            return true;
        } catch (error: any) {
            console.error("Signup failed:", error);
            Alert.alert("Signup Failed", error.message);
            return false;
        } finally {
            setIsLoading(false);
        }
    };

    const verifyAndSignIn = async (usernameOrEmail: string, password: string) => {
        setIsLoading(true);
        try {
            const confirmCmd = new AdminConfirmSignUpCommand({
                UserPoolId: USER_POOL_ID,
                Username: usernameOrEmail,
            });
            await cognitoClient.send(confirmCmd);

            // Re-run the sign in now that they are confirmed!
            await signIn(usernameOrEmail, password);
            return true;
        } catch (error: any) {
            console.error("Verification failed:", error);
            Alert.alert("Verification Failed", error.message);
            return false;
        } finally {
            setIsLoading(false);
        }
    };

    const signOut = () => { setUser(null); };

    return (
        <AuthContext.Provider value={{ user, isLoading, signIn, signUp, verifyAndSignIn, signOut }}>
            {children}
        </AuthContext.Provider>
    );
}