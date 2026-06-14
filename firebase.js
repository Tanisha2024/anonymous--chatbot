// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyDj-LEDn5FiyMQHh2sggT-WERXtStmoMhQ",
  authDomain: "anonymous-chatbot-5a25f.firebaseapp.com",
  projectId: "anonymous-chatbot-5a25f",
  storageBucket: "anonymous-chatbot-5a25f.firebasestorage.app",
  messagingSenderId: "586402074799",
  appId: "1:586402074799:web:01a952c6b59d0f07abc45a",
  measurementId: "G-P1DY546WXH"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth=getAuth(app)

export {app,auth};