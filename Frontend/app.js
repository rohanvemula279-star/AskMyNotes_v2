document.addEventListener('DOMContentLoaded', () => {
    const pdfInput = document.getElementById('pdf-input');
    const fileDropZone = document.querySelector('.file-drop');
    const uploadStatus = document.getElementById('upload-status');
    
    const questionTextarea = document.getElementById('question');
    const askBtn = document.getElementById('ask-btn');
    const statusText = document.getElementById('status');
    
    const answerCard = document.getElementById('answer');
    const qtypePill = document.getElementById('qtype-pill');
    const toolPill = document.getElementById('tool-pill');
    const answerText = document.getElementById('answer-text');
    const sourcesDetails = document.getElementById('sources');
    const sourcesList = document.getElementById('sources-list');
    
    let isFileUploaded = false;
    let uploadedFileName = '';

    const API_BASE = 'http://127.0.0.1:8000';

    // Process PDF upload
    async function handleFileUpload(file) {
        if (!file) {
            uploadStatus.textContent = '';
            isFileUploaded = false;
            return;
        }

        if (!file.name.toLowerCase().endsWith('.pdf')) {
            uploadStatus.textContent = 'Error: Please upload a valid PDF document (.pdf)';
            uploadStatus.style.color = '#ef4444';
            isFileUploaded = false;
            return;
        }

        uploadStatus.textContent = `Uploading and processing: "${file.name}"...`;
        uploadStatus.style.color = 'var(--text-secondary)';
        
        const formData = new FormData();
        formData.append('file', file);

        try {
            const response = await fetch(`${API_BASE}/upload`, {
                method: 'POST',
                body: formData
            });
            
            if (!response.ok) {
                const err = await response.json();
                throw new Error(err.detail || 'Upload failed');
            }
            
            const data = await response.json();
            uploadedFileName = file.name;
            uploadStatus.textContent = `✓ Processed "${file.name}" successfully! Document is ready for analysis.`;
            uploadStatus.style.color = 'var(--accent-1)';
            isFileUploaded = true;
        } catch (error) {
            if (error.name === 'TypeError' || (error.message && error.message.includes('Failed to fetch'))) {
                uploadStatus.textContent = 'Error: Cannot connect to backend server. Make sure FastAPI server is running on http://127.0.0.1:8000 (cd Backend && python -m uvicorn main:app --reload)';
            } else {
                uploadStatus.textContent = `Error: ${error.message}`;
            }
            uploadStatus.style.color = '#ef4444';
            isFileUploaded = false;
        }
    }

    // Input Change Event
    pdfInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
            handleFileUpload(e.target.files[0]);
        }
    });

    // Drag & Drop Support
    if (fileDropZone) {
        ['dragenter', 'dragover'].forEach(eventName => {
            fileDropZone.addEventListener(eventName, (e) => {
                e.preventDefault();
                e.stopPropagation();
                fileDropZone.style.borderColor = 'var(--accent-1)';
                fileDropZone.style.background = 'rgba(16, 185, 129, 0.1)';
            }, false);
        });

        ['dragleave', 'drop'].forEach(eventName => {
            fileDropZone.addEventListener(eventName, (e) => {
                e.preventDefault();
                e.stopPropagation();
                fileDropZone.style.borderColor = 'var(--input-border)';
                fileDropZone.style.background = 'var(--input-bg)';
            }, false);
        });

        fileDropZone.addEventListener('drop', (e) => {
            const dt = e.dataTransfer;
            const files = dt.files;
            if (files && files.length > 0) {
                pdfInput.files = files;
                handleFileUpload(files[0]);
            }
        });
    }

    // Keyboard shortcut (Ctrl+Enter or Cmd+Enter)
    questionTextarea.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            askBtn.click();
        }
    });

    // Helper for formatting answer markdown/text nicely
    function formatMarkdown(text) {
        if (!text) return '';
        
        let html = text
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
            
        // Inline code
        html = html.replace(/`([^`]+)`/g, '<code style="background: rgba(16, 185, 129, 0.15); padding: 2px 6px; border-radius: 4px; font-family: monospace;">$1</code>');
        
        // Bold
        html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
        
        // Italic
        html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
        
        // Lines to bullet points / paragraphs
        const lines = html.split('\n');
        let formatted = '';
        let inList = false;

        lines.forEach(line => {
            const trimmed = line.trim();
            if (trimmed.startsWith('* ') || trimmed.startsWith('- ') || trimmed.startsWith('• ')) {
                if (!inList) {
                    formatted += '<ul style="list-style-type: disc; padding-left: 24px; margin: 12px 0;">';
                    inList = true;
                }
                formatted += `<li style="margin-bottom: 6px;">${trimmed.substring(2)}</li>`;
            } else {
                if (inList) {
                    formatted += '</ul>';
                    inList = false;
                }
                if (trimmed.length > 0) {
                    formatted += `<p style="margin-bottom: 12px; line-height: 1.6;">${trimmed}</p>`;
                }
            }
        });

        if (inList) {
            formatted += '</ul>';
        }

        return formatted;
    }

    // Handle Ask Question
    askBtn.addEventListener('click', async () => {
        const question = questionTextarea.value.trim();
        
        if (!isFileUploaded) {
            statusText.textContent = 'Please upload a PDF document first.';
            statusText.style.color = '#ef4444';
            return;
        }
        
        if (!question) {
            statusText.textContent = 'Please enter a question.';
            statusText.style.color = '#ef4444';
            return;
        }

        // UI Feedback: processing
        statusText.textContent = 'Analyzing document and generating answer...';
        statusText.style.color = 'var(--accent-1)';
        
        askBtn.disabled = true;
        askBtn.style.opacity = '0.7';
        askBtn.style.cursor = 'not-allowed';
        answerCard.hidden = true;

        try {
            const response = await fetch(`${API_BASE}/ask`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ question: question })
            });

            if (!response.ok) {
                const err = await response.json();
                throw new Error(err.detail || 'Failed to get answer from backend.');
            }

            const data = await response.json();

            // Re-enable button
            askBtn.disabled = false;
            askBtn.style.opacity = '1';
            askBtn.style.cursor = 'pointer';
            statusText.textContent = 'Analysis complete!';
            setTimeout(() => { statusText.textContent = ''; }, 3000);
            
            // Populate Answer Meta
            qtypePill.textContent = `Category: ${data.predicted_category || 'General Inquiry'}`;
            qtypePill.hidden = false;
            
            toolPill.textContent = uploadedFileName ? `Doc: ${uploadedFileName}` : 'Document Q&A';
            toolPill.hidden = false;
            
            // Render answer HTML
            answerText.innerHTML = formatMarkdown(data.answer);
            
            // Populate Sources
            sourcesList.innerHTML = '';
            if (data.sources && data.sources.length > 0) {
                data.sources.forEach(source => {
                    const li = document.createElement('li');
                    li.style.marginBottom = '10px';
                    li.style.padding = '8px 12px';
                    li.style.background = 'rgba(255, 255, 255, 0.05)';
                    li.style.borderRadius = '8px';
                    li.style.borderLeft = '3px solid var(--accent-1)';
                    li.innerHTML = `<span style="color: var(--accent-1); font-weight: 600;">Page ${source.page}:</span> ${source.content}`;
                    sourcesList.appendChild(li);
                });
                sourcesDetails.hidden = false;
            } else {
                sourcesDetails.hidden = true;
            }
            
            // Show the answer card
            answerCard.hidden = false;
            
            // Scroll to answer smoothly
            answerCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
            
        } catch (error) {
            // Re-enable button
            askBtn.disabled = false;
            askBtn.style.opacity = '1';
            askBtn.style.cursor = 'pointer';
            
            if (error.name === 'TypeError' || (error.message && error.message.includes('Failed to fetch'))) {
                statusText.textContent = 'Error: Cannot connect to backend server. Make sure FastAPI server is running on http://127.0.0.1:8000';
            } else {
                statusText.textContent = `Error: ${error.message}`;
            }
            statusText.style.color = '#ef4444';
        }
    });
});
