import { Mail } from 'lucide-react';

export default function Profile({ session }) {
  
  return (
    <div className="max-w-3xl mx-auto p-6 animate-fade-in">
      <h1 className="text-3xl font-bold text-gray-900 mb-8">Your Profile</h1>
      
      <div className="glass rounded-3xl p-8 shadow-sm border border-gray-100">
        <div className="flex items-center gap-6 mb-8 pb-8 border-b border-gray-100">
          <div className="w-24 h-24 bg-brand-100 rounded-full flex items-center justify-center text-brand-600 text-3xl font-bold">
            {session?.user?.email?.charAt(0).toUpperCase() || 'U'}
          </div>
          <div>
            <h2 className="text-2xl font-bold text-gray-800">Traveler</h2>
            <p className="text-gray-500 flex items-center gap-2"><Mail className="w-4 h-4"/> {session?.user?.email}</p>
          </div>
        </div>

        <p className="text-sm text-gray-600">Sign-in account details. Profile editing and self-service account deletion are not yet available.</p>
      </div>
    </div>
  );
}
