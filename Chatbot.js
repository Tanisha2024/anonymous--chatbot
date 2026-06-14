import React, { useState, useEffect, useRef } from 'react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, doc, setDoc, onSnapshot, collection, query, orderBy, getDocs, addDoc } from 'firebase/firestore';

const App = () => {
  // State for messages, user input, and loading status
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [userId, setUserId] = useState(null);

  // Firestore and Auth instances
  const dbRef = useRef(null);
  const authRef = useRef(null);
  const chatDocRef = useRef(null);
  const messagesEndRef = useRef(null);

  // 1. Initialize Firebase and sign in anonymously
  useEffect(() => {
    const initFirebase = async () => {
      try {
        const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';
        const firebaseConfig = JSON.parse(typeof __firebase_config !== 'undefined' ? __firebase_config : '{}');
        const initialAuthToken = typeof __initial_auth_token !== 'undefined' ? __initial_auth_token : null;

        if (Object.keys(firebaseConfig).length === 0) {
          console.error("Firebase config is missing.");
          return;
        }

        const app = initializeApp(firebaseConfig);
        dbRef.current = getFirestore(app);
        authRef.current = getAuth(app);

        // Sign in with the custom token or anonymously
        onAuthStateChanged(authRef.current, async (user) => {
          if (user) {
            console.log("User authenticated:", user.uid);
            setUserId(user.uid);
            chatDocRef.current = doc(dbRef.current, `/artifacts/${appId}/users/${user.uid}/chatHistory/conversation`);
            setIsAuthReady(true);
          } else if (initialAuthToken) {
            await signInWithCustomToken(authRef.current, initialAuthToken);
          } else {
            await signInAnonymously(authRef.current);
          }
        });

      } catch (error) {
        console.error("Error initializing Firebase:", error);
      }
    };
    initFirebase();
  }, []);

  // 2. Listen for real-time messages from Firestore
  useEffect(() => {
    if (isAuthReady && chatDocRef.current) {
      const q = query(collection(dbRef.current, `/artifacts/${__app_id}/users/${userId}/chatHistory/conversation/messages`));

      const unsubscribe = onSnapshot(q, (snapshot) => {
        const fetchedMessages = [];
        snapshot.forEach(doc => {
          fetchedMessages.push({ id: doc.id, ...doc.data() });
        });
        // Sort messages by timestamp to ensure correct order
        fetchedMessages.sort((a, b) => a.timestamp.toDate() - b.timestamp.toDate());
        setMessages(fetchedMessages);
        
        // Scroll to the latest message
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
      }, (error) => {
        console.error("Error fetching messages:", error);
      });

      // Clean up listener on component unmount
      return () => unsubscribe();
    }
  }, [isAuthReady, userId]);

  // Function to send a message to Firestore and trigger a Gemini API call
  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!input.trim() || loading || !isAuthReady) return;

    // Add user message to Firestore
    const userMessage = {
      text: input,
      sender: 'user',
      timestamp: new Date()
    };
    
    try {
      await addDoc(collection(dbRef.current, `/artifacts/${__app_id}/users/${userId}/chatHistory/conversation/messages`), userMessage);
    } catch (error) {
      console.error("Error saving user message to Firestore:", error);
    }
    
    setInput('');
    setLoading(true);

    // Call the Gemini API to get a response
    try {
      const chatHistory = messages.map(msg => ({
        role: msg.sender === 'user' ? 'user' : 'model',
        parts: [{ text: msg.text }]
      }));
      chatHistory.push({ role: 'user', parts: [{ text: input }] });
      
      const payload = {
        contents: chatHistory,
      };

      // Exponential backoff for API calls
      const callApiWithRetry = async (retries = 0) => {
        const apiKey = "AIzaSyB8tntergZt78dqw5TUhmxGxZaiMLhgM5U";
        const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-05-20:generateContent?key=${apiKey}`;
        
        try {
          const response = await fetch(apiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          
          if (!response.ok) {
            if (response.status === 429 && retries < 5) {
              const delay = Math.pow(2, retries) * 1000;
              console.warn(`Rate limit hit. Retrying in ${delay}ms...`);
              await new Promise(resolve => setTimeout(resolve, delay));
              return callApiWithRetry(retries + 1);
            }
            throw new Error(`API call failed with status: ${response.status}`);
          }
          
          const result = await response.json();
          return result;
        } catch (error) {
          console.error("Error during API call:", error);
          throw error;
        }
      };

      const result = await callApiWithRetry();

      // Check for valid response structure
      if (result.candidates && result.candidates.length > 0 &&
          result.candidates[0].content && result.candidates[0].content.parts &&
          result.candidates[0].content.parts.length > 0) {
        const botResponseText = result.candidates[0].content.parts[0].text;
        
        // Add Gemini's response to Firestore
        const botMessage = {
          text: botResponseText,
          sender: 'bot',
          timestamp: new Date()
        };
        await addDoc(collection(dbRef.current, `/artifacts/${__app_id}/users/${userId}/chatHistory/conversation/messages`), botMessage);
      } else {
        console.error("Invalid API response format:", result);
        const errorMessage = "I'm sorry, I couldn't generate a response. Please try again.";
        const botMessage = { text: errorMessage, sender: 'bot', timestamp: new Date() };
        await addDoc(collection(dbRef.current, `/artifacts/${__app_id}/users/${userId}/chatHistory/conversation/messages`), botMessage);
      }
    } catch (error) {
      console.error("Error processing message:", error);
      const errorMessage = "There was an error connecting to the service. Please try again.";
      const botMessage = { text: errorMessage, sender: 'bot', timestamp: new Date() };
      await addDoc(collection(dbRef.current, `/artifacts/${__app_id}/users/${userId}/chatHistory/conversation/messages`), botMessage);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col h-screen bg-gray-100 font-sans antialiased text-gray-800">
      {/* Header section with title and user ID */}
      <header className="bg-white shadow-md p-4 text-center">
        <h1 className="text-2xl font-bold text-blue-800">Anonymous Reporting Chatbot</h1>
        <p className="text-sm mt-1 text-gray-500">
          This conversation is anonymous. The system does not store any personally identifiable information.
          Your unique user ID is <code className="break-all">{userId || 'Loading...'}</code>.
        </p>
      </header>

      {/* Main chat window */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.map((msg, index) => (
          <div
            key={index}
            className={`flex ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            <div
              className={`max-w-xs md:max-w-md lg:max-w-lg p-4 rounded-lg shadow-md ${
                msg.sender === 'user'
                  ? 'bg-blue-500 text-white rounded-br-none'
                  : 'bg-white text-gray-800 rounded-bl-none'
              }`}
            >
              {msg.text}
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex justify-start">
            <div className="bg-white p-4 rounded-lg shadow-md rounded-bl-none">
              <span className="animate-pulse">Typing...</span>
            </div>
          </div>
        )}
        {/* Invisible element to scroll to */}
        <div ref={messagesEndRef} />
      </div>

      {/* Input form */}
      <form onSubmit={handleSendMessage} className="bg-white p-4 shadow-inner">
        <div className="flex items-center space-x-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={!isAuthReady || loading}
            placeholder="Type your report here..."
            className="flex-1 p-3 border border-gray-300 rounded-full focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed"
          />
          <button
            type="submit"
            disabled={!isAuthReady || loading}
            className="bg-blue-500 text-white p-3 rounded-full shadow-lg hover:bg-blue-600 transition-colors duration-300 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 12h14m-7-7l7 7-7 7" />
            </svg>
          </button>
        </div>
      </form>
    </div>
  );
};

export default App;
