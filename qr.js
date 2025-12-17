import express from 'express';
import fs from 'fs';
import pino from 'pino';
import { makeWASocket, useMultiFileAuthState, makeCacheableSignalKeyStore, Browsers, jidNormalizedUser, fetchLatestBaileysVersion } from '@whiskeysockets/baileys';
import { delay } from '@whiskeysockets/baileys';
import QRCode from 'qrcode';
import qrcodeTerminal from 'qrcode-terminal';

const router = express.Router();

// Fonction pour supprimer des fichiers ou répertoires
function removeFile(FilePath) {
    try {
        if (!fs.existsSync(FilePath)) return false;
        fs.rmSync(FilePath, { recursive: true, force: true });
        return true;
    } catch (e) {
        console.error('Erreur lors de la suppression du fichier:', e);
        return false;
    }
}

router.get('/', async (req, res) => {
    // Générer une session unique pour chaque requête pour éviter les conflits
    const sessionId = Date.now().toString() + Math.random().toString(36).substr(2, 9);
    const dirs = `./qr_sessions/session_${sessionId}`;

    // S'assurer que le répertoire qr_sessions existe
    if (!fs.existsSync('./qr_sessions')) {
        fs.mkdirSync('./qr_sessions', { recursive: true });
    }

    async function initiateSession() {
        // ✅ CORRECTION PERMANENTE: Créer le dossier de session avant toute chose
        if (!fs.existsSync(dirs)) fs.mkdirSync(dirs, { recursive: true });

        const { state, saveCreds } = await useMultiFileAuthState(dirs);

        try {
            const { version, isLatest } = await fetchLatestBaileysVersion();
            
            let qrGenerated = false;
            let responseSent = false;

            // Logique de gestion du QR Code
            const handleQRCode = async (qr) => {
                if (qrGenerated || responseSent) return;
                
                qrGenerated = true;
                console.log('🟢 QR Code Généré! Scannez-le avec votre application WhatsApp.');
                console.log('📋 Instructions:');
                console.log('1. Ouvrez WhatsApp sur votre téléphone');
                console.log('2. Allez dans Paramètres > Appareils liés');
                console.log('3. Appuyez sur "Lier un appareil"');
                console.log('4. Scannez le QR code ci-dessous');
                // Afficher le QR dans le terminal
                //qrcodeTerminal.generate(qr, { small: true });
                try {
                    // Générer le QR code comme URL de données
                    const qrDataURL = await QRCode.toDataURL(qr, {
                        errorCorrectionLevel: 'M',
                        type: 'image/png',
                        quality: 0.92,
                        margin: 1,
                        color: {
                            dark: '#000000',
                            light: '#FFFFFF'
                        }
                    });

                    if (!responseSent) {
                        responseSent = true;
                        console.log('QR Code généré avec succès');
                        await res.send({ 
                            qr: qrDataURL, 
                            message: 'QR Code Généré! Scannez-le avec votre application WhatsApp.',
                            instructions: [
                                '1. Ouvrez WhatsApp sur votre téléphone',
                                '2. Allez dans Paramètres > Appareils liés',
                                '3. Appuyez sur "Lier un appareil"',
                                '4. Scannez le QR code ci-dessus'
                            ]
                        });
                    }
                } catch (qrError) {
                    console.error('Erreur lors de la génération du QR code:', qrError);
                    if (!responseSent) {
                        responseSent = true;
                        res.status(500).send({ code: 'Échec de la génération du QR code' });
                    }
                }
            };

            // Configuration améliorée du socket Baileys
            const socketConfig = {
                version,
                logger: pino({ level: 'silent' }),
                browser: Browsers.windows('Chrome'), // Utilisation de l'énumération Browsers pour une meilleure compatibilité
                auth: {
                    creds: state.creds,
                    keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "fatal" }).child({ level: "fatal" })),
                },
                markOnlineOnConnect: false, // Désactiver pour réduire les problèmes de connexion
                generateHighQualityLinkPreview: false, // Désactiver pour réduire les problèmes de connexion
                defaultQueryTimeoutMs: 60000, // Augmenter le timeout
                connectTimeoutMs: 60000, // Augmenter le timeout de connexion
                keepAliveIntervalMs: 30000, // Maintenir la connexion active
                retryRequestDelayMs: 250, // Délai avant nouvelle tentative
                maxRetries: 5, // Nombre maximum de tentatives
            };

            // Créer le socket et lier les événements
            let sock = makeWASocket(socketConfig);
            let reconnectAttempts = 0;
            const maxReconnectAttempts = 3;

            // Fonction de gestionnaire d'événements de connexion
            const handleConnectionUpdate = async (update) => {
                const { connection, lastDisconnect, qr } = update;
                console.log(`🔄 Mise à jour de la connexion: ${connection || 'indéfini'}`);

                if (qr && !qrGenerated) {
                    await handleQRCode(qr);
                }

                if (connection === 'open') {
                    console.log('✅ Connecté avec succès!');
                    console.log('💾 Session sauvegardée dans:', dirs);
                    reconnectAttempts = 0; // Réinitialiser les tentatives de reconnexion après une connexion réussie
                    
                    try {
                        
                        
                        // Lire le fichier de session
                        const sessionKnight = fs.readFileSync(dirs + '/creds.json');
                        
                        // Obtenir le JID de l'utilisateur à partir de la session
                        const userJid = Object.keys(sock.authState.creds.me || {}).length > 0 
                            ? jidNormalizedUser(sock.authState.creds.me.id) 
                            : null;
                            
                        if (userJid) {
                            // Envoyer le fichier de session à l'utilisateur
                            await sock.sendMessage(userJid, {
                                document: sessionKnight,
                                mimetype: 'application/json',
                                fileName: 'creds.json'
                            });
                            console.log("📄 Fichier de session envoyé avec succès à", userJid);
                            
                            // Envoyer la miniature vidéo avec légende
                            await sock.sendMessage(userJid, {
                                image: { url: 'https://i.ibb.co/1GXzLs96/IMG-20251123-WA0037.jpg' },
                                caption: `📡《 *SUPREMUS BOT CONSOLE* 》📡`
                            });
                            console.log("✅ Message envoyé avec succès");
                            
                            // Envoyer le message d'avertissement
                            await sock.sendMessage(userJid, {
                                text: `⚠️Ne partagez pas ce fichier ⚠️\n 
┌┤✑  SUPREMUS PROD Core Dev
│└────────────┈ ⳹        
│👑 *DEV :* John Supremus
└─────────────────┈ ⳹\n\n`
                            });
                        } else {
                            console.log("❌ Impossible de déterminer le JID de l'utilisateur pour envoyer le fichier de session");
                        }
                    } catch (error) {
                        console.error("Erreur lors de l'envoi du fichier de session:", error);
                    }
                    
                    // Nettoyer la session après une connexion réussie et l'envoi des fichiers
                    setTimeout(() => {
                        console.log('🧹 Nettoyage de la session...');
                        const deleted = removeFile(dirs);
                        if (deleted) {
                            console.log('✅ Session nettoyée avec succès');
                        } else {
                            console.log('❌ Échec du nettoyage du dossier de session');
                        }
                    }, 15000); // Attendre 15 secondes avant le nettoyage pour s'assurer que les messages sont envoyés
                }

                if (connection === 'close') {
                    console.log('❌ Connexion fermée');
                    if (lastDisconnect?.error) {
                        console.log('❗ Dernière erreur de déconnexion:', lastDisconnect.error);
                    }
                    
                    const statusCode = lastDisconnect?.error?.output?.statusCode;
                    
                    // Gérer les codes d'erreur spécifiques
                    if (statusCode === 401) {
                        console.log('🔐 Déconnecté - besoin d\'un nouveau QR code');
                        removeFile(dirs);
                    } else if (statusCode === 515 || statusCode === 503) {
                        console.log(`🔄 Erreur de flux (${statusCode}) - tentative de reconnexion...`);
                        reconnectAttempts++;
                        
                        if (reconnectAttempts <= maxReconnectAttempts) {
                            console.log(`🔄 Tentative de reconnexion ${reconnectAttempts}/${maxReconnectAttempts}`);
                            // Attendre un peu avant de reconnecter
                            setTimeout(() => {
                                try {
                                    sock = makeWASocket(socketConfig);
                                    sock.ev.on('connection.update', handleConnectionUpdate);
                                    sock.ev.on('creds.update', saveCreds);
                                } catch (err) {
                                    console.error('Échec de la reconnexion:', err);
                                }
                            }, 2000);
                        } else {
                            console.log('❌ Nombre maximum de tentatives de reconnexion atteint');
                            if (!responseSent) {
                                responseSent = true;
                                res.status(503).send({ code: 'Échec de la connexion après plusieurs tentatives' });
                            }
                        }
                    } else {
                        console.log('🔄 Connexion perdue - tentative de reconnexion...');
                        // Laisser la reconnexion se faire automatiquement
                    }
                }
            };

            // Lier le gestionnaire d'événements
            sock.ev.on('connection.update', handleConnectionUpdate);

            sock.ev.on('creds.update', saveCreds);

            // Définir un timeout pour nettoyer si aucun QR n'est généré
            setTimeout(() => {
                if (!responseSent) {
                    responseSent = true;
                    res.status(408).send({ code: 'Timeout de génération du QR code' });
                    removeFile(dirs);
                }
            }, 30000); // Timeout de 30 secondes

        } catch (err) {
            console.error('Erreur lors de l\'initialisation de la session:', err);
            if (!res.headersSent) {
                res.status(503).send({ code: 'Service Indisponible' });
            }
            removeFile(dirs);
        }
    }

    await initiateSession();
});

// Gestionnaire global d'exceptions non capturées
process.on('uncaughtException', (err) => {
    let e = String(err);
    if (e.includes("conflict")) return;
    if (e.includes("not-authorized")) return;
    if (e.includes("Socket connection timeout")) return;
    if (e.includes("rate-overlimit")) return;
    if (e.includes("Connection Closed")) return;
    if (e.includes("Timed Out")) return;
    if (e.includes("Value not found")) return;
    if (e.includes("Stream Errored")) return;
    if (e.includes("Stream Errored (restart required)")) return;
    if (e.includes("statusCode: 515")) return;
    if (e.includes("statusCode: 503")) return;
    console.log('Exception capturée: ', err);
});

export default router;