import express from 'express';
import fs from 'fs';
import pino from 'pino';
import { makeWASocket, useMultiFileAuthState, delay, makeCacheableSignalKeyStore, Browsers, jidNormalizedUser, fetchLatestBaileysVersion } from '@whiskeysockets/baileys';
import pn from 'awesome-phonenumber';

const router = express.Router();

// S'assurer que le répertoire de session existe
function removeFile(FilePath) {
    try {
        if (!fs.existsSync(FilePath)) return false;
        fs.rmSync(FilePath, { recursive: true, force: true });
    } catch (e) {
        console.error('Erreur lors de la suppression du fichier:', e);
    }
}

router.get('/', async (req, res) => {
    let num = req.query.number;
    let dirs = './' + (num || `session`);

    // Supprimer la session existante si présente
    await removeFile(dirs);

    // Nettoyer le numéro de téléphone - supprimer tous les caractères non numériques
    num = num.replace(/[^0-9]/g, '');

    // Valider le numéro de téléphone en utilisant awesome-phonenumber
    const phone = pn('+' + num);
    if (!phone.isValid()) {
        if (!res.headersSent) {
            return res.status(400).send({ code: 'Numéro de téléphone invalide. Veuillez entrer votre numéro international complet (ex: 15551234567 pour US, 447911123456 pour UK, 84987654321 pour Vietnam, etc.) sans le + ni les espaces.' });
        }
        return;
    }
    // Utiliser le format de numéro international (E.164, sans '+')
    num = phone.getNumber('e164').replace('+', '');

    async function initiateSession() {
        const { state, saveCreds } = await useMultiFileAuthState(dirs);

        try {
            const { version, isLatest } = await fetchLatestBaileysVersion();
            let KnightBot = makeWASocket({
                version,
                auth: {
                    creds: state.creds,
                    keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "fatal" }).child({ level: "fatal" })),
                },
                printQRInTerminal: false,
                logger: pino({ level: "fatal" }).child({ level: "fatal" }),
                browser: Browsers.windows('Chrome'),
                markOnlineOnConnect: false,
                generateHighQualityLinkPreview: false,
                defaultQueryTimeoutMs: 60000,
                connectTimeoutMs: 60000,
                keepAliveIntervalMs: 30000,
                retryRequestDelayMs: 250,
                maxRetries: 5,
            });

            KnightBot.ev.on('connection.update', async (update) => {
                const { connection, lastDisconnect, isNewLogin, isOnline } = update;

                if (connection === 'open') {
                    console.log("✅ Connecté avec succès!");
                    console.log("📱 Envoi du fichier de session à l'utilisateur...");
                    
                    try {
                        const sessionKnight = fs.readFileSync(dirs + '/creds.json');

                        // Envoyer le fichier de session à l'utilisateur
                        const userJid = jidNormalizedUser(num + '@s.whatsapp.net');
                        await KnightBot.sendMessage(userJid, {
                            document: sessionKnight,
                            mimetype: 'application/json',
                            fileName: 'creds.json'
                        });
                        console.log("📄 Fichier de session envoyé avec succès");

                        // Envoyer la miniature vidéo avec légende
                        await KnightBot.sendMessage(userJid, {
                            image: { url: 'https://i.ibb.co/1GXzLs96/IMG-20251123-WA0037.jpg' },
                            caption: `📡《 *SUPREMUS BOT CONSOLE* 》📡`
                        });
                        console.log("✅ Message envoyé avec succès");

                        // Envoyer le message d'avertissement
                        await KnightBot.sendMessage(userJid, {
                            text: `⚠️Ne partagez pas ce fichier ⚠️\n 
┌┤✑  SUPREMUS PROD Core Dev
│└────────────┈ ⳹        
│👑 *DEV :* John Supremus
└─────────────────┈ ⳹\n\n`
                        });
                        console.log("⚠️ Message d'avertissement envoyé avec succès");

                        // Nettoyer la session après utilisation
                        console.log("🧹 Nettoyage de la session...");
                        await delay(1000);
                        removeFile(dirs);
                        console.log("✅ Session nettoyée avec succès");
                        console.log("🎉 Processus terminé avec succès!");
                        // Ne pas quitter le processus, simplement terminer gracieusement
                    } catch (error) {
                        console.error("❌ Erreur lors de l'envoi des messages:", error);
                        // Nettoyer quand même la session même si l'envoi échoue
                        removeFile(dirs);
                        // Ne pas quitter le processus, simplement terminer gracieusement
                    }
                }

                if (isNewLogin) {
                    console.log("🔐 Nouvelle connexion via code d'appairage");
                }

                if (isOnline) {
                    console.log("📶 Le client est en ligne");
                }

                if (connection === 'close') {
                    const statusCode = lastDisconnect?.error?.output?.statusCode;

                    if (statusCode === 401) {
                        console.log("❌ Déconnecté de WhatsApp. Besoin de générer un nouveau code d'appairage.");
                    } else {
                        console.log("🔁 Connexion fermée — redémarrage...");
                        initiateSession();
                    }
                }
            });

            if (!KnightBot.authState.creds.registered) {
                await delay(3000); // Attendre 3 secondes avant de demander le code d'appairage
                num = num.replace(/[^\d+]/g, '');
                if (num.startsWith('+')) num = num.substring(1);

                try {
                    let code = await KnightBot.requestPairingCode(num);
                    code = code?.match(/.{1,4}/g)?.join('-') || code;
                    if (!res.headersSent) {
                        console.log({ num, code });
                        await res.send({ code });
                    }
                } catch (error) {
                    console.error('Erreur lors de la demande du code d\'appairage:', error);
                    if (!res.headersSent) {
                        res.status(503).send({ code: 'Échec de l\'obtention du code d\'appairage. Veuillez vérifier votre numéro de téléphone et réessayer.' });
                    }
                }
            }

            KnightBot.ev.on('creds.update', saveCreds);
        } catch (err) {
            console.error('Erreur lors de l\'initialisation de la session:', err);
            if (!res.headersSent) {
                res.status(503).send({ code: 'Service Indisponible' });
            }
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